/**
 * `week`: the year played as a sound. The weeks are a glowing audio waveform
 * running cyan, then cobalt, then pink across the year, and a yellow playhead
 * parks on the loudest week.
 *
 * Built to frame 06 (`notes/wrapped-frames/06-week.png`), with the two rules
 * newer than it: the art takes most of the screen, and light is strands or
 * dots. So each week is a cluster of hair-thin sample strands rather than a
 * filled pill, its glow is a haze of dots, and behind the chart the year's
 * loudness recedes into the upper right as stacked ridgelines - an
 * analyser's waterfall, flowing away while the slide holds. The front trace is
 * the chart and is the only one with labels.
 *
 * Motion: the playhead sweeps the year and the strands rise behind it, the
 * ridges lighting a beat later one by one; it glides back to the peak
 * and parks there, and the peak flashes yellow. Then the waterfall flows
 * slowly back and the strands breathe. The ridges are drawn far to near, each
 * with its underside filled in the ground colour, so nearer ones hide farther
 * ones as in Unknown Pleasures.
 *
 * The text is measured line by line (`textLines`, main.css's sizes); light is
 * dimmed only on each line and a tight margin, and the ridges keep right of
 * the text block. `ctx.textBox` is the fallback when measuring fails.
 *
 * Everything is drawn in device pixels by three draw calls (strands, dots,
 * labels) and positioned in the vertex shader, so a frame costs a handful of
 * uniform writes. Labels are canvas textures at device resolution, placed on
 * whole pixels, and never on a text line.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  Points,
  Scene,
  ShaderMaterial,
  Vector4,
  AdditiveBlending,
  NormalBlending,
  DoubleSide,
  CustomBlending,
  OneFactor,
  OneMinusSrcAlphaFactor
} from 'three'
import { MAX_LINES, labelLeft, textLines, weekLayout } from '@shared/wrappedScenes/week'
import type { TextRect } from '@shared/wrappedScenes/week'
import type { SceneFactory } from '../scene'
import { shaderColor } from '../kitC'

const INTRO_MS = 3000
/** The playhead's sweep across the year. */
const SWEEP_MS = 1700
/** It parks on the peak here, after gliding back. */
const PARK_MS = 2350
/** Each waterfall layer lights this long after the one in front of it. */
const LAYER_DELAY_MS = 20
const LAYERS = 36
/** A ridge's height, in front-trace amplitudes. */
const RIDGE = 1.5
/** Layers per second the waterfall flows back once the slide holds. */
const FLOW = 0.75
/** The farthest ridge's scale toward the vanishing point. */
const FAR_INV = 0.14
/** The soft margin, CSS px, over which light is dimmed toward a text line. */
const MARGIN = 14
/** The ridges' wider margin, so they fade into the text rather than stop. */
const RIDGE_MARGIN = 36
/** The peak's bloom: dots thrown off when the playhead parks. */
const BLOOM_DOTS = 320
const BLOOM_MS = 620
const RESIZE_DEBOUNCE_MS = 160

const COMMON = /* glsl */ `
uniform vec2 uDev;      // drawing buffer, device px
uniform float uPr;
uniform vec4 uLay;      // x0, x1, axis y, amplitude (CSS px)
uniform vec4 uPlay;     // playhead x, dot y, tail y (CSS px), intro clock ms
uniform vec4 uKeep[${MAX_LINES}]; // text lines l, t, r, b (CSS px)
uniform float uKeepN;
uniform vec4 uBlock;    // the text block, down to the waveform: the ridges stay right of it
uniform float uHold;    // seconds into the hold
uniform float uParked;
uniform float uFlash;
uniform vec3 uCyan;
uniform vec3 uCobalt;
uniform vec3 uPink;
uniform vec3 uYellow;

vec3 yearHue(float t) {
  return t < 0.5 ? mix(uCyan, uCobalt, t * 2.0) : mix(uCobalt, uPink, t * 2.0 - 1.0);
}
float sweepX(float ms) {
  float p = clamp(ms / ${SWEEP_MS.toFixed(1)}, 0.0, 1.0);
  p = p * p * (3.0 - 2.0 * p);
  return mix(uLay.x - 40.0, uLay.y + 40.0, p);
}
/* 0 to 1 as the sweep passes x: the strand rises behind the playhead. */
float grown(float x, float delay) {
  float g = clamp((sweepX(uPlay.w - delay) - x) / 110.0, 0.0, 1.0);
  return 1.0 - pow(1.0 - g, 3.0);
}
vec4 toClip(vec2 dev) {
  return vec4(dev.x / uDev.x * 2.0 - 1.0, 1.0 - dev.y / uDev.y * 2.0, 0.0, 1.0);
}
`

const MASK = /* glsl */ `
/* Light is dimmed to nothing on each text line, over a soft margin. */
float textMask(float margin) {
  vec2 p = vec2(gl_FragCoord.x, uDev.y - gl_FragCoord.y) / uPr;
  float m = 1.0;
  for (int i = 0; i < ${MAX_LINES}; i++) {
    if (float(i) >= uKeepN) break;
    vec4 k = uKeep[i];
    vec2 q = max(k.xy - p, p - k.zw);
    m = min(m, smoothstep(0.0, margin, length(max(q, 0.0))));
  }
  return m;
}
float blockMask(float margin) {
  vec2 p = vec2(gl_FragCoord.x, uDev.y - gl_FragCoord.y) / uPr;
  vec2 q = max(uBlock.xy - p, p - uBlock.zw);
  return smoothstep(0.0, margin, length(max(q, 0.0)));
}
`

const STRAND_VERT = /* glsl */ `
${COMMON}
uniform vec2 uVP;       // vanishing point, CSS px
uniform vec2 uDepth;    // 1/z of the nearest and the farthest ridge
uniform float uScroll;
uniform float uHead;    // playhead's own light
uniform float uPeakN;   // the peak's x, 0-1 across the chart (-1 for none)
attribute vec4 aA;      // x and height at each end, 0-1
uniform vec3 uNight;
attribute vec4 aB;      // layer (-1 playhead, 0 front, 1.. ridges), year position, peak or fill, seed
varying vec3 vCol;
varying float vFill;
varying float vRidge;
varying float vDx;
varying float vAlong;
varying float vHalf;
varying float vSigma;
varying float vMargin;

void main() {
  float layer = aB.x;
  bool peak = aB.z > 0.5;
  float xa = mix(uLay.x, uLay.y, aA.x);
  float xb = mix(uLay.x, uLay.y, aA.z);
  vec2 pa;
  vec2 pb;
  vec3 col;
  float sigma = 0.62;
  vMargin = ${MARGIN.toFixed(1)};
  vFill = 0.0;
  vRidge = step(0.5, layer);
  if (layer < -0.5) {
    pa = vec2(uPlay.x, uPlay.y);
    pb = vec2(uPlay.x, uPlay.z);
    col = uYellow * 0.95 * uHead;
    sigma = 0.7;
  } else if (layer < 0.5) {
    float g = grown(xa, 0.0);
    float lead = (sweepX(uPlay.w) - xa) / 24.0;
    float head = exp(-lead * lead);
    float breathe = 1.0 + 0.05 * sin(uHold * 2.3 + aB.w * 37.0) * min(uHold, 1.0);
    float h = max(1.5, uLay.w * aA.y * breathe) * max(g, 0.04);
    pa = vec2(xa, uLay.z - h);
    pb = vec2(xa, uLay.z + h);
    col = yearHue(aB.y);
    float gain = (0.2 + 0.8 * g) * (1.0 + 1.4 * head);
    if (peak) {
      col = mix(col, uYellow, uParked);
      gain *= 1.0 + 2.6 * uFlash;
    }
    col *= gain;
  } else {
    /* A ridge: the year's loudness again, receding into the upper right with
       the ridges evenly spaced on screen (1/z linear in depth). */
    float depth = layer - 1.0 + fract(uScroll);
    float u = depth / ${LAYERS.toFixed(1)};
    float inv = mix(uDepth.x, uDepth.y, u);
    float delay = layer * ${LAYER_DELAY_MS.toFixed(1)};
    float ga = grown(xa, delay);
    float gb = grown(xb, delay);
    /* Each physical ridge keeps its own small variation as it flows back,
       keyed on its id rather than its slot, so a wrap never jumps. */
    float id = layer - floor(uScroll);
    float vary = 0.82 + 0.18 * sin(id * 1.73 + uHold * 0.5);
    float lift = uLay.w * ${RIDGE.toFixed(2)} * vary;
    pa = uVP + (vec2(xa, uLay.z - aA.y * lift * ga) - uVP) * inv;
    pb = uVP + (vec2(xb, uLay.z - aA.w * lift * gb) - uVP) * inv;
    float fade = smoothstep(0.0, 0.06, u);
    if (peak) {
      /* The ridge's underside, in the ground colour, drawn before its line
         and after every farther ridge: nearer ridges hide farther ones. */
      vec2 corner = position.x < 0.0 ? pa : pb;
      float bx = position.x < 0.0 ? xa : xb;
      vec2 base = uVP + (vec2(bx, uLay.z) - uVP) * inv + vec2(0.0, 1.0);
      vFill = fade;
      vCol = uNight;
      gl_Position = toClip(mix(base, corner, position.y * 0.5 + 0.5) * uPr);
      return;
    }
    float xm = (aA.x + aA.z) * 0.5;
    col = mix(yearHue(aB.y), uCobalt, u * 0.45);
    if (uPeakN >= 0.0) {
      float near = (xm - uPeakN) * 45.0;
      float column = uParked * exp(-near * near);
      col = mix(col, uYellow * 1.25, column);
      col *= 1.0 + 0.6 * column;
    }
    col *= fade * pow(1.0 - u, 1.1) * 0.85 * step(0.001, max(ga, gb));
    sigma = 0.65;
    vMargin = ${RIDGE_MARGIN.toFixed(1)};
  }
  vec2 a = pa * uPr;
  vec2 b = pb * uPr;
  if (layer > -0.5 && layer < 0.5) {
    a.x = floor(a.x) + 0.5;
    b.x = a.x;
  }
  vec2 d = b - a;
  float len = max(length(d), 0.001);
  vec2 t = len > 0.001 ? d / len : vec2(0.0, 1.0);
  vec2 n = vec2(-t.y, t.x);
  float halfDev = len * 0.5;
  float ext = halfDev + 2.0;
  vDx = position.x * 4.0;
  vAlong = position.y * ext;
  vHalf = halfDev;
  vSigma = sigma;
  vCol = col;
  gl_Position = toClip((a + b) * 0.5 + t * vAlong + n * vDx);
}
`

const STRAND_FRAG = /* glsl */ `
${COMMON}
${MASK}
varying vec3 vCol;
varying float vDx;
varying float vAlong;
varying float vHalf;
varying float vSigma;
varying float vMargin;
varying float vFill;
varying float vRidge;
void main() {
  if (vFill > 0.0) {
    gl_FragColor = vec4(vCol * vFill, vFill);
    return;
  }
  float core = exp(-vDx * vDx / (2.0 * vSigma * vSigma));
  float halo = exp(-vDx * vDx / 10.0) * 0.2;
  float ends = clamp(vHalf - abs(vAlong) + 0.5, 0.0, 1.0);
  float hot = max(vCol.r, max(vCol.g, vCol.b));
  vec3 rgb = vCol * (core + halo) + vec3(core * core * 0.22 * hot);
  float mask = vRidge > 0.5 ? blockMask(vMargin) : textMask(vMargin);
  gl_FragColor = vec4(rgb * ends * mask, 0.0);
}
`

const DOT_VERT = /* glsl */ `
${COMMON}
uniform float uHead;
uniform float uBloomT;  // ms since the playhead parked, -1 before
uniform float uPeakX;   // CSS px
attribute vec4 aP;      // x 0-1, y in amplitudes from the axis, size (device px), kind
attribute vec4 aQ;      // year position, alpha, seed, peak
varying vec3 vCol;
void main() {
  float kind = aP.w;
  vec2 c;
  vec3 col;
  float size = aP.z;
  if (kind < 0.5) {
    c = vec2(mix(uLay.x, uLay.y, aP.x), uLay.z + aP.y * uLay.w);
    col = uCyan * aQ.y;
  } else if (kind < 1.5) {
    float x = mix(uLay.x, uLay.y, aP.x);
    float g = grown(x, 60.0);
    float twinkle = 0.65 + 0.35 * sin(uHold * (1.1 + aQ.z * 2.0) + aQ.z * 51.0);
    c = vec2(x, uLay.z + aP.y * uLay.w * g);
    col = yearHue(aQ.x);
    if (aQ.w > 0.5) col = mix(col, uYellow, uParked) * (1.0 + 1.2 * uFlash);
    col *= aQ.y * twinkle * g;
  } else if (kind < 2.5) {
    c = uPlay.xy;
    col = uYellow * uHead * (1.0 + 0.12 * sin(uHold * 1.6));
  } else {
    /* The bloom: aP.xy is a direction, aQ.x a speed, thrown from the peak. */
    float t = uBloomT;
    float out1 = 1.0 - exp(-max(t, 0.0) / 170.0);
    c = vec2(uPeakX, uLay.z + aQ.z * uLay.w) + aP.xy * aQ.x * uLay.w * 0.85 * out1;
    float life = step(0.0, t) * exp(-max(t, 0.0) / 230.0)
      * (1.0 - smoothstep(${(BLOOM_MS - 220).toFixed(1)}, ${BLOOM_MS.toFixed(1)}, t));
    col = mix(uYellow, vec3(1.0), 0.35 * aQ.y) * life * (1.0 + 1.5 * aQ.y);
    size *= 1.0 + 0.6 * (1.0 - out1);
  }
  vec2 dev = c * uPr;
  if (kind < 0.5) dev = floor(dev) + 0.5;
  vCol = col;
  gl_PointSize = size;
  gl_Position = toClip(dev);
}
`

const DOT_FRAG = /* glsl */ `
${COMMON}
${MASK}
varying vec3 vCol;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = exp(-d * d * 3.0) * (1.0 - smoothstep(0.85, 1.0, d));
  vec3 rgb = vCol * a + vec3(a * a * 0.25 * max(vCol.r, max(vCol.g, vCol.b)));
  gl_FragColor = vec4(rgb * textMask(${MARGIN.toFixed(1)}), 1.0);
}
`

const LABEL_VERT = /* glsl */ `
uniform vec2 uDev;
uniform vec4 uRect;     // device px: x, y, w, h
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  vec2 dev = uRect.xy + vec2(vUv.x, 1.0 - vUv.y) * uRect.zw;
  gl_Position = vec4(dev.x / uDev.x * 2.0 - 1.0, 1.0 - dev.y / uDev.y * 2.0, 0.0, 1.0);
}
`

const LABEL_FRAG = /* glsl */ `
uniform sampler2D uTex;
uniform float uAlpha;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(uTex, vUv);
  gl_FragColor = vec4(t.rgb, t.a * uAlpha);
}
`

/** Deterministic noise, so every build of the slide is the same picture. */
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let r = Math.imul(s ^ (s >>> 15), 1 | s)
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

const week: SceneFactory = (ctx) => {
  const { renderer, palette, textBox } = ctx
  const hues = palette.hues
  const chart = ctx.slide.chart
  const bars = chart !== undefined && chart.kind === 'bars' ? chart.bars : []
  const data = weekLayout(bars, ctx.year)
  const n = data.envelope.length

  let width = ctx.width
  let height = ctx.height

  const camera = new OrthographicCamera()
  const scene = new Scene()

  const common = {
    uDev: { value: [1, 1] },
    uPr: { value: 1 },
    uLay: { value: [0, 1, 0, 1] },
    uPlay: { value: [0, 0, 0, 0] },
    uKeep: { value: Array.from({ length: MAX_LINES }, () => new Vector4()) },
    uKeepN: { value: 0 },
    uBlock: { value: new Vector4() },
    uBloomT: { value: -1 },
    uPeakX: { value: 0 },
    uHold: { value: 0 },
    uParked: { value: 0 },
    uFlash: { value: 0 },
    uHead: { value: 0 },
    uCyan: { value: shaderColor(hues.cyan) },
    uCobalt: { value: shaderColor(hues.cobalt).lerp(shaderColor(hues.cyan), 0.12) },
    uPink: { value: shaderColor(hues.pink) },
    uYellow: { value: shaderColor(hues.yellow) }
  }

  const strandMat = new ShaderMaterial({
    uniforms: {
      ...common,
      uVP: { value: [0, 0] },
      uDepth: { value: [0.8, FAR_INV] },
      uPeakN: { value: -1 },
      uScroll: { value: 0 },
      uNight: { value: shaderColor(hues.night) }
    },
    vertexShader: STRAND_VERT,
    fragmentShader: STRAND_FRAG,
    side: DoubleSide,
    /* Premultiplied: a line writes alpha 0 and adds light; a ridge's
       underside writes alpha 1 and replaces what is behind it. */
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    depthTest: false,
    depthWrite: false,
    transparent: true
  })
  const dotMat = new ShaderMaterial({
    uniforms: common,
    vertexShader: DOT_VERT,
    fragmentShader: DOT_FRAG,
    blending: AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    transparent: true
  })
  const labelMat = (): ShaderMaterial =>
    new ShaderMaterial({
      uniforms: {
        uDev: common.uDev,
        uRect: { value: [0, 0, 0, 0] },
        uTex: { value: null },
        uAlpha: { value: 0 }
      },
      vertexShader: LABEL_VERT,
      fragmentShader: LABEL_FRAG,
      blending: NormalBlending,
      depthTest: false,
      depthWrite: false,
      transparent: true
    })
  const monthsMat = labelMat()
  const peakMat = labelMat()

  /* One quad, shared by the strand instances and both labels. */
  const quad = new BufferGeometry()
  quad.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)
  )
  quad.setIndex([0, 1, 2, 0, 2, 3])

  const strands = new Mesh(new InstancedBufferGeometry(), strandMat)
  const dots = new Points(new BufferGeometry(), dotMat)
  const monthsQuad = new Mesh(quad, monthsMat)
  const peakQuad = new Mesh(quad, peakMat)
  for (const m of [strands, dots, monthsQuad, peakQuad]) {
    m.frustumCulled = false
    scene.add(m)
  }
  dots.renderOrder = 1
  monthsQuad.renderOrder = 2
  peakQuad.renderOrder = 2

  const measureCanvas = document.createElement('canvas').getContext('2d')
  const widthOf = (text: string, font: string): number => {
    if (measureCanvas === null) return NaN
    measureCanvas.font = font
    return measureCanvas.measureText(text).width
  }
  let keeps: TextRect[] = []

  /* Layout in CSS px, recomputed on every resize (cheap arithmetic). */
  const lay = { x0: 0, x1: 1, step: 1, axis: 0, amp: 1, dotY: 0, tailY: 0, monthY: 0 }
  const layout = (): void => {
    const pr = renderer.getPixelRatio()
    const devW = Math.round(width * pr)
    const devH = Math.round(height * pr)
    common.uDev.value = [devW, devH]
    common.uPr.value = devW / width
    lay.x0 = width * 0.06
    lay.x1 = width * 0.94
    lay.step = (lay.x1 - lay.x0) / Math.max(1, n)
    /* The text's measured lines, or the whole text box if they cannot be. */
    keeps = textLines(ctx.slide, width, height, widthOf) ?? [
      {
        l: textBox.left * width,
        t: textBox.top * height,
        r: textBox.right * width,
        b: textBox.bottom * height
      }
    ]
    keeps.forEach((k, i) => common.uKeep.value[i].set(k.l, k.t, k.r, k.b))
    common.uKeepN.value = keeps.length
    const textBottom = Math.max(...keeps.map((k) => k.b))
    /* The waveform's band runs from just under the text to above the month
       row, about the frame's 0.2 H at its tallest. */
    lay.monthY = height - 64 - 14
    const bottom = lay.monthY - 20
    const top = textBottom + 40
    lay.amp = Math.max(14, Math.min(height * 0.1, (bottom - top) / 2))
    lay.axis = bottom - lay.amp
    lay.dotY = Math.max(textBottom + 14, lay.axis - lay.amp - 22)
    lay.tailY = lay.axis + lay.amp + 10
    // One clean edge for the ridges: the text block's right, down to the wave.
    common.uBlock.value.set(
      Math.min(...keeps.map((k) => k.l)) - 200,
      Math.min(...keeps.map((k) => k.t)) - 200,
      Math.max(...keeps.map((k) => k.r)),
      lay.axis - lay.amp
    )
    common.uLay.value = [lay.x0, lay.x1, lay.axis, lay.amp]
    /* The ridges recede to the upper right. The nearest stands on a baseline
       just clear of the front trace, so the chart itself is never overdrawn. */
    const vp = [width * 0.88, height * -0.1]
    const near = (lay.axis - lay.amp - 10 - vp[1]) / (lay.axis - vp[1])
    strandMat.uniforms.uVP.value = vp
    strandMat.uniforms.uDepth.value = [near, FAR_INV]
    strandMat.uniforms.uPeakN.value = data.peak >= 0 && n > 0 ? (data.peak + 0.5) / n : -1
    common.uPeakX.value = data.peak >= 0 ? peakX() : 0
  }

  const peakX = (): number => lay.x0 + (data.peak + 0.5) * lay.step

  /* The strands and dots, rebuilt when the size settles: how many strands a
     week holds depends on how many device pixels it spans. */
  const build = (): void => {
    const pr = common.uPr.value
    const clusterDev = lay.step * 0.62 * pr
    const k = Math.min(11, Math.max(3, Math.round(clusterDev / 2.6)))
    const span = lay.x1 - lay.x0
    const random = rng(1201)
    const a: number[] = []
    const b: number[] = []
    const push = (xa: number, ha: number, xb: number, hb: number, b4: number[]): void => {
      a.push(xa, ha, xb, hb)
      b.push(...b4)
    }
    const front: [number, number, number, number, number[]][] = []
    data.envelope.forEach((env, i) => {
      const centre = (i + 0.5) * lay.step
      const t = n > 1 ? i / (n - 1) : 0.5
      const peak = i === data.peak ? 1 : 0
      for (let j = 0; j < k; j++) {
        const u = (j - (k - 1) / 2) / (k / 2)
        const bell = Math.sqrt(Math.max(0, 1 - u * u * 0.6))
        const off = (j - (k - 1) / 2) * ((lay.step * 0.62) / k)
        const x = (centre + off) / span
        const h = env * bell * (0.82 + 0.18 * random())
        front.push([x, h, x, h, [0, t, peak, random()]])
      }
    })
    /* The ridges: the envelope through the week centres, Catmull-Rom so a
       ridge is a curve rather than a polyline, never below zero. */
    const env = (i: number): number => data.envelope[Math.min(n - 1, Math.max(0, i))]
    const along = (p: number): number => {
      const i = Math.floor(p)
      const f = p - i
      const [p0, p1, p2, p3] = [env(i - 1), env(i), env(i + 1), env(i + 2)]
      const v =
        0.5 *
        (2 * p1 +
          (p2 - p0) * f +
          (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f +
          (3 * p1 - p0 - 3 * p2 + p3) * f * f * f)
      return Math.max(0, v)
    }
    const SUB = 4
    /* Farthest ridge first, and each ridge's underside before its line:
       instances draw in order, so nearer ridges hide farther ones. */
    for (let l = LAYERS; l >= 1; l--)
      for (const fill of [1, 0])
        for (let s = 0; s < (n - 1) * SUB; s++) {
          const pa = s / SUB
          const pb = (s + 1) / SUB
          const t = n > 1 ? (pa + pb) / 2 / (n - 1) : 0.5
          push((pa + 0.5) / n, along(pa), (pb + 0.5) / n, along(pb), [l, t, fill, 0])
        }
    for (const f of front) push(...f)
    if (n > 0) push(0, 0, 0, 0, [-1, 0, 0, 0])
    const geo = new InstancedBufferGeometry()
    geo.setIndex([0, 1, 2, 0, 2, 3])
    geo.setAttribute('position', quad.getAttribute('position').clone())
    geo.setAttribute('aA', new InstancedBufferAttribute(new Float32Array(a), 4))
    geo.setAttribute('aB', new InstancedBufferAttribute(new Float32Array(b), 4))
    geo.instanceCount = a.length / 4
    strands.geometry.dispose()
    strands.geometry = geo

    const p: number[] = []
    const q: number[] = []
    const dot = (x: number, y: number, size: number, kind: number, qq: number[]): void => {
      p.push(x, y, size, kind)
      q.push(...qq)
    }
    if (n > 0) {
      /* The scope's dotted graticule: the axis, and a line between months. */
      const every = 5 / pr
      for (let x = 0; x <= span; x += every) dot(x / span, 0, 1.6, 0, [0, 0.3, 0, 0])
      const ampDev = lay.amp * pr
      data.months.slice(1).forEach((m) => {
        const x = (m.from * lay.step) / span
        for (let y = -1.18; y <= 1.18; y += 5 / ampDev) dot(x, y, 1.4, 0, [0, 0.12, 0, 0])
      })
    }
    /* The glow, as a haze of dots round each week rather than a blur. */
    data.envelope.forEach((env, i) => {
      const t = n > 1 ? i / (n - 1) : 0.5
      const count = Math.round(10 + 110 * env)
      for (let d = 0; d < count; d++) {
        const gx = (random() + random() + random() - 1.5) * 0.9
        const gy = (random() * 2 - 1) * Math.pow(random(), 0.6)
        const x = ((i + 0.5) * lay.step + gx * lay.step * 0.62) / span
        dot(x, gy * Math.max(env, 0.05) * 1.25, (1.3 + random() * 1.7) * Math.max(1, pr * 0.8), 1, [
          t,
          0.16 + 0.42 * random(),
          random(),
          i === data.peak ? 1 : 0
        ])
      }
    })
    if (data.peak >= 0) {
      dot(0, 0, 9 * Math.max(1, pr * 0.8), 2, [0, 1, 0, 0])
      const env = data.envelope[data.peak]
      for (let d = 0; d < BLOOM_DOTS; d++) {
        const a = random() * Math.PI * 2
        // Wider than tall, like the strands' own spread.
        dot(Math.cos(a) * 1.4, Math.sin(a), (2.2 + 2.2 * random()) * Math.max(1, pr * 0.8), 3, [
          0.25 + Math.pow(random(), 0.7),
          random(),
          (random() * 2 - 1) * env,
          0
        ])
      }
    }
    const dotGeo = new BufferGeometry()
    dotGeo.setAttribute('aP', new BufferAttribute(new Float32Array(p), 4))
    dotGeo.setAttribute('aQ', new BufferAttribute(new Float32Array(q), 4))
    // Positions come from aP; three still wants a 'position' to count vertices.
    dotGeo.setAttribute('position', new BufferAttribute(new Float32Array((p.length / 4) * 3), 3))
    dots.geometry.dispose()
    dots.geometry = dotGeo

    paintLabels()
  }

  /* Labels: canvases at device resolution, on whole device pixels. */
  let monthsTex: CanvasTexture | null = null
  let peakTex: CanvasTexture | null = null
  const texture = (canvas: HTMLCanvasElement): CanvasTexture => {
    const tex = new CanvasTexture(canvas)
    tex.minFilter = NearestFilter
    tex.magFilter = NearestFilter
    tex.generateMipmaps = false
    return tex
  }
  const paintLabels = (): void => {
    const pr = common.uPr.value
    const [devW] = common.uDev.value
    monthsTex?.dispose()
    peakTex?.dispose()
    monthsTex = null
    peakTex = null

    const bandH = Math.ceil(22 * pr)
    const monthsCanvas = document.createElement('canvas')
    monthsCanvas.width = devW
    monthsCanvas.height = bandH
    const mc = monthsCanvas.getContext('2d')
    if (mc !== null) {
      mc.font = `600 ${Math.round(13 * pr)}px Archivo, sans-serif`
      mc.textAlign = 'center'
      mc.textBaseline = 'middle'
      mc.fillStyle = palette.text
      mc.globalAlpha = 0.75
      let right = -Infinity
      for (const m of data.months) {
        const x = (lay.x0 + ((m.from + m.to + 1) / 2) * lay.step) * pr
        const w = mc.measureText(m.name).width
        if (x - w / 2 < right + 6 * pr) continue
        mc.fillText(m.name, Math.round(x), Math.round(bandH / 2))
        right = x + w / 2
      }
      monthsTex = texture(monthsCanvas)
    }
    monthsMat.uniforms.uTex.value = monthsTex
    monthsMat.uniforms.uRect.value = [0, Math.round((lay.monthY - 11) * pr), devW, bandH]

    if (data.peak >= 0) {
      const peakCanvas = document.createElement('canvas')
      const font = `700 ${Math.round(15 * pr)}px Archivo, sans-serif`
      const probe = peakCanvas.getContext('2d')
      if (probe !== null) {
        probe.font = font
        const w = Math.ceil(probe.measureText(data.peakLabel).width) + 4
        const h = Math.ceil(22 * pr)
        peakCanvas.width = w
        peakCanvas.height = h
        const pc = peakCanvas.getContext('2d')
        if (pc !== null) {
          pc.font = font
          pc.textBaseline = 'middle'
          pc.fillStyle = hues.yellow
          pc.fillText(data.peakLabel, 2, Math.round(h / 2))
        }
        peakTex = texture(peakCanvas)
        const left = labelLeft(peakX() * pr, w, 12 * pr, devW - 16 * pr)
        peakMat.uniforms.uRect.value = [Math.round(left), Math.round(lay.dotY * pr - h / 2), w, h]
      }
    }
    peakMat.uniforms.uTex.value = peakTex
    peakQuad.visible = peakTex !== null
    monthsQuad.visible = monthsTex !== null
  }

  layout()
  build()
  let alive = true
  // Archivo may arrive after the first measure: measure and lay out again with it.
  Promise.all([500, 600, 700, 900].map((w) => document.fonts?.load(`${w} 24px Archivo`)))
    .then(() => {
      if (!alive) return
      layout()
      build()
    })
    .catch(() => {})

  /* The clock: `te` is the slide's time, pushed past the intro by a skip. */
  let shift = 0
  let lastT = 0
  let pending = false

  const draw = (te: number): void => {
    const sweepEnd = lay.x1 + 40
    let px: number
    if (te < SWEEP_MS) {
      const p = smooth(0, 1, te / SWEEP_MS)
      px = lay.x0 - 40 + (sweepEnd - lay.x0 + 40) * p
    } else if (data.peak >= 0) {
      px = sweepEnd + (peakX() - sweepEnd) * smooth(SWEEP_MS, PARK_MS, te)
    } else px = sweepEnd
    const parked = data.peak >= 0 ? smooth(PARK_MS - 60, PARK_MS + 140, te) : 0
    const flash =
      data.peak >= 0 && te > PARK_MS
        ? Math.exp(-(te - PARK_MS) / 240) * (1 - smooth(PARK_MS + 420, INTRO_MS - 50, te))
        : 0
    /* The playhead's own light: on while it moves, gone if there is no peak
       to park on, and off the chart's ends while it overshoots them. */
    const onChart = smooth(lay.x0 - 40, lay.x0, px) * (1 - smooth(lay.x1, lay.x1 + 40, px))
    const head = data.peak >= 0 ? Math.max(onChart, parked) : onChart
    const hold = Math.max(0, te - INTRO_MS) / 1000
    common.uPlay.value = [px, lay.dotY, lay.tailY, te]
    common.uHold.value = hold
    common.uParked.value = parked
    common.uFlash.value = flash
    common.uHead.value = head
    common.uBloomT.value = data.peak >= 0 && te >= PARK_MS ? te - PARK_MS : -1
    strandMat.uniforms.uScroll.value = (FLOW * hold * hold) / (hold + 1.5)
    monthsMat.uniforms.uAlpha.value = pending ? 0 : smooth(200, 900, te)
    peakMat.uniforms.uAlpha.value = pending ? 0 : parked
    renderer.render(scene, camera)
  }

  let timer: ReturnType<typeof setTimeout> | null = null

  return {
    introMs: INTRO_MS,
    frame(t: number): void {
      lastT = t
      draw(t + shift)
    },
    still(): void {
      draw(INTRO_MS + 6000)
    },
    skipIntro(): void {
      shift = Math.max(shift, INTRO_MS - lastT)
    },
    resize(w: number, h: number): void {
      width = w
      height = h
      layout()
      pending = true
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        pending = false
        build()
      }, RESIZE_DEBOUNCE_MS)
    },
    dispose(): void {
      alive = false
      if (timer !== null) clearTimeout(timer)
      strands.geometry.dispose()
      dots.geometry.dispose()
      quad.dispose()
      strandMat.dispose()
      dotMat.dispose()
      monthsMat.dispose()
      peakMat.dispose()
      monthsTex?.dispose()
      peakTex?.dispose()
    }
  }
}

export default week
