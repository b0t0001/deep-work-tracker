/**
 * `week`: the year as an analyser's waterfall, filling the frame. One ridge
 * per week, 52 or 53 of them, in the Unknown Pleasures stacked arrangement -
 * and each ridge is **that week's own seven days**, Catmull-Rom'd into a
 * curve, so a week whose work sat on two days is a different shape from one
 * spread evenly and a dead week is a flat line.
 *
 * The stack marches up and to the right as the year runs, so a thin dotted
 * month axis along the bottom still says where in the year you are looking.
 * Heights are each day's hours against the year's biggest day raised to
 * `GAMMA`, which exaggerates: the user asked for the differences amplified,
 * and the biggest week has to tower rather than merely lead.
 *
 * The biggest week's ridge is yellow and carries its `01/12` label.
 *
 * Motion: the ridges light in sequence across the year, the peak flashes as
 * the sweep passes it, then the stack breathes. Nothing flows: the shape is
 * data now, so moving it would be a lie.
 *
 * The text is measured line by line (`textLines`, main.css's sizes) and the
 * scene dims only its own light in a soft margin around those lines; the art
 * runs behind the words rather than dodging them. `ctx.textBox` is the
 * fallback when measuring fails.
 *
 * Two draw calls carry the picture (ridges, axis dots) plus the two label
 * quads, and every position is computed in the vertex shader, so a frame costs
 * a handful of uniform writes.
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
import {
  MAX_LINES,
  labelLeft,
  ridgeCurve,
  ridgeHeight,
  textLines,
  weekRidges
} from '@shared/wrappedScenes/week'
import type { TextRect } from '@shared/wrappedScenes/week'
import type { SceneFactory } from '../scene'
import { shaderColor } from '../kitC'

const INTRO_MS = 2600
/** The ridges light in sequence across the year over this long. */
const SWEEP_MS = 1900
/** How hard the weekly heights are exaggerated. Above 1 pulls quiet weeks flat. */
const GAMMA = 1.25
/** Samples along one ridge: eight spans (zero, seven days, zero). */
const SAMPLES = 48
/** The stack, as fractions of the frame: left edge, how far the origins march. */
const X0 = 0.045
const ORIGIN_SPAN = 0.58
/** One ridge's own width, so the last one ends just inside the right edge. */
const RIDGE_W = 0.345
/**
 * How far the baselines climb over the year. Flat enough that the biggest
 * week - which is usually not the last one - still rises clear of the
 * headline rather than cresting behind it.
 */
const RISE = 0.42
/** The headroom kept above the tallest ridge, and the most any may stand. */
const TOP = 0.05
const MAX_LIFT = 0.62
/** The soft margin, CSS px, over which the scene's light fades into a text line. */
const MARGIN = 20
const RESIZE_DEBOUNCE_MS = 160

const COMMON = /* glsl */ `
uniform vec2 uDev;      // drawing buffer, device px
uniform float uPr;
uniform vec4 uLay;      // x0, dx per week, week 0's baseline y, dy per week (CSS px)
uniform vec4 uRidge;    // ridge width, biggest day's height (CSS px), weeks, peak index
uniform float uSweep;   // the slide's clock, ms
uniform float uHold;    // seconds into the hold
uniform float uFlash;
uniform vec4 uKeep[${MAX_LINES}]; // text lines l, t, r, b (CSS px)
uniform float uKeepN;
uniform vec3 uCyan;
uniform vec3 uCobalt;
uniform vec3 uPink;
uniform vec3 uYellow;

vec3 yearHue(float t) {
  return t < 0.5 ? mix(uCyan, uCobalt, t * 2.0) : mix(uCobalt, uPink, t * 2.0 - 1.0);
}
/* 0 to 1 as the sweep reaches this week: the ridge rises where it stands. */
float revealed(float w) {
  float head = uSweep / ${SWEEP_MS.toFixed(1)} * (uRidge.z + 4.0) - 2.0;
  float g = clamp(head - w, 0.0, 1.0);
  return g * g * (3.0 - 2.0 * g);
}
vec4 toClip(vec2 dev) {
  return vec4(dev.x / uDev.x * 2.0 - 1.0, 1.0 - dev.y / uDev.y * 2.0, 0.0, 1.0);
}
`

const MASK = /* glsl */ `
/* Light fades to nothing on each text line, over a soft margin - no plate. */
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
`

const RIDGE_VERT = /* glsl */ `
${COMMON}
uniform vec3 uNight;
attribute vec4 aA;      // u and height at each end of the segment, 0-1
attribute vec4 aB;      // week index, year position, 1 for the underside fill, seed
varying vec3 vCol;
varying float vFill;
varying float vDx;
varying float vAlong;
varying float vHalf;
varying float vSigma;

void main() {
  float w = aB.x;
  float g = revealed(w);
  if (g <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 org = vec2(uLay.x + w * uLay.y, uLay.z - w * uLay.w);
  float breathe = 1.0 + 0.035 * sin(uHold * 1.4 + w * 0.8 + aB.w * 6.0);
  float lift = uRidge.y * g * breathe;
  vec2 pa = org + vec2(aA.x * uRidge.x, -aA.y * lift);
  vec2 pb = org + vec2(aA.z * uRidge.x, -aA.w * lift);
  if (aB.z > 0.5) {
    /* The ridge's underside, in the ground colour, drawn before its own line
       and after every farther ridge: nearer ridges hide farther ones. */
    vec2 corner = position.x < 0.0 ? pa : pb;
    float bu = position.x < 0.0 ? aA.x : aA.z;
    vec2 base = org + vec2(bu * uRidge.x, 1.0);
    vFill = 1.0;
    /* Barely tinted toward the week's own colour: enough that a ridge reads as
       a body rather than a hole, far too dark to touch the text's contrast. */
    vCol = mix(uNight, yearHue(aB.y), 0.09);
    gl_Position = toClip(mix(base, corner, position.y * 0.5 + 0.5) * uPr);
    return;
  }
  vFill = 0.0;
  float depth = uRidge.z > 1.0 ? w / (uRidge.z - 1.0) : 0.0;
  bool peak = uRidge.w >= 0.0 && abs(w - uRidge.w) < 0.5;
  vec3 col = yearHue(aB.y) * mix(1.0, 0.52, depth);
  vSigma = 0.62;
  if (peak) {
    col = uYellow * (1.45 + 2.4 * uFlash);
    vSigma = 0.85;
  }
  vec2 a = pa * uPr;
  vec2 b = pb * uPr;
  vec2 d = b - a;
  float len = max(length(d), 0.001);
  vec2 t = d / len;
  vec2 n = vec2(-t.y, t.x);
  float halfDev = len * 0.5;
  vDx = position.x * 4.0;
  vAlong = position.y * (halfDev + 2.0);
  vHalf = halfDev;
  vCol = col * g;
  gl_Position = toClip((a + b) * 0.5 + t * vAlong + n * vDx);
}
`

const RIDGE_FRAG = /* glsl */ `
${COMMON}
${MASK}
varying vec3 vCol;
varying float vFill;
varying float vDx;
varying float vAlong;
varying float vHalf;
varying float vSigma;
void main() {
  if (vFill > 0.0) {
    gl_FragColor = vec4(vCol, 1.0);
    return;
  }
  float core = exp(-vDx * vDx / (2.0 * vSigma * vSigma));
  float halo = exp(-vDx * vDx / 10.0) * 0.22;
  float ends = clamp(vHalf - abs(vAlong) + 0.5, 0.0, 1.0);
  float hot = max(vCol.r, max(vCol.g, vCol.b));
  vec3 rgb = vCol * (core + halo) + vec3(core * core * 0.22 * hot);
  gl_FragColor = vec4(rgb * ends * textMask(${MARGIN.toFixed(1)}), 0.0);
}
`

const DOT_VERT = /* glsl */ `
${COMMON}
uniform vec3 uAxis;
attribute vec4 aP;      // x, y (CSS px), size (device px), alpha
varying vec3 vCol;
void main() {
  vCol = uAxis * aP.w * smoothstep(0.0, 700.0, uSweep);
  gl_PointSize = aP.z;
  gl_Position = toClip(floor(vec2(aP.x, aP.y) * uPr) + 0.5);
}
`

const DOT_FRAG = /* glsl */ `
${COMMON}
${MASK}
varying vec3 vCol;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = exp(-d * d * 3.0) * (1.0 - smoothstep(0.85, 1.0, d));
  gl_FragColor = vec4(vCol * a * textMask(${MARGIN.toFixed(1)}), 1.0);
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
  const data = weekRidges(ctx.rows, ctx.year)
  const n = data.weeks.length
  /* A ridge is its week's shape (`ridgeCurve`) at its week's height. */
  const curves = data.weeks.map((w) => {
    const amp = ridgeHeight(w.hours, data.topHours, GAMMA)
    return ridgeCurve(w.days, SAMPLES).map((h) => h * amp)
  })
  const amps = curves.map((c) => Math.max(0, ...c))

  let width = ctx.width
  let height = ctx.height

  const camera = new OrthographicCamera()
  const scene = new Scene()

  const common = {
    uDev: { value: [1, 1] },
    uPr: { value: 1 },
    uLay: { value: [0, 1, 0, 1] },
    uRidge: { value: [1, 1, Math.max(1, n), data.peak] },
    uSweep: { value: 0 },
    uHold: { value: 0 },
    uFlash: { value: 0 },
    uKeep: { value: Array.from({ length: MAX_LINES }, () => new Vector4()) },
    uKeepN: { value: 0 },
    uCyan: { value: shaderColor(hues.cyan) },
    uCobalt: { value: shaderColor(hues.cobalt).lerp(shaderColor(hues.cyan), 0.12) },
    uPink: { value: shaderColor(hues.pink) },
    uYellow: { value: shaderColor(hues.yellow) }
  }

  const ridgeMat = new ShaderMaterial({
    uniforms: { ...common, uNight: { value: shaderColor(hues.night) } },
    vertexShader: RIDGE_VERT,
    fragmentShader: RIDGE_FRAG,
    side: DoubleSide,
    /* Premultiplied: a line writes alpha 0 and adds light; a ridge's underside
       writes alpha 1 and replaces what is behind it. */
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    depthTest: false,
    depthWrite: false,
    transparent: true
  })
  const dotMat = new ShaderMaterial({
    uniforms: { ...common, uAxis: { value: shaderColor(palette.text) } },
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

  /* One quad, shared by the ridge instances and both labels. */
  const quad = new BufferGeometry()
  quad.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)
  )
  quad.setIndex([0, 1, 2, 0, 2, 3])

  const ridges = new Mesh(new InstancedBufferGeometry(), ridgeMat)
  const dots = new Points(new BufferGeometry(), dotMat)
  const monthsQuad = new Mesh(quad, monthsMat)
  const peakQuad = new Mesh(quad, peakMat)
  for (const m of [ridges, dots, monthsQuad, peakQuad]) {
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
  const lay = { x0: 0, dx: 1, base: 0, dy: 1, ridgeW: 1, lift: 1, axisY: 0, monthY: 0 }
  const layout = (): void => {
    const pr = renderer.getPixelRatio()
    const devW = Math.round(width * pr)
    const devH = Math.round(height * pr)
    common.uDev.value = [devW, devH]
    common.uPr.value = devW / width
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

    lay.monthY = height - 64 - 16
    lay.axisY = lay.monthY - 20
    lay.base = lay.axisY - 10
    lay.x0 = width * X0
    lay.dx = (width * ORIGIN_SPAN) / Math.max(1, n - 1)
    lay.dy = (height * RISE) / Math.max(1, n - 1)
    lay.ridgeW = width * RIDGE_W
    /* One height for every ridge, the largest that keeps the tallest of them
       inside the frame: a far week's baseline is already most of the way up,
       so a fixed height would send its crest off the top. */
    let lift = height * MAX_LIFT
    amps.forEach((amp, w) => {
      if (amp > 0) lift = Math.min(lift, (lay.base - w * lay.dy - height * TOP) / amp)
    })
    lay.lift = Math.max(0, lift)
    common.uLay.value = [lay.x0, lay.dx, lay.base, lay.dy]
    common.uRidge.value = [lay.ridgeW, lay.lift, Math.max(1, n), data.peak]
  }

  /* The dotted month axis, and the labels. Rebuilt when the size settles. */
  const build = (): void => {
    const pr = common.uPr.value
    const random = rng(1201)
    const a: number[] = []
    const b: number[] = []
    /* Farthest week first, and each ridge's underside before its own line:
       instances draw in order, so nearer ridges hide farther ones. */
    const seeds = data.weeks.map(() => random())
    const pass = (w: number, fill: number): void => {
      const curve = curves[w]
      const t = n > 1 ? w / (n - 1) : 0.5
      for (let s = 0; s < SAMPLES; s++) {
        a.push(s / SAMPLES, curve[s], (s + 1) / SAMPLES, curve[s + 1])
        b.push(w, t, fill, seeds[w])
      }
    }
    for (let w = n - 1; w >= 0; w--) for (const fill of [1, 0]) pass(w, fill)
    /* The biggest week's own line again, over everything: it is the one the
       slide is about, and an early peak would otherwise be buried under the
       two or three ridges that happen to stand in front of it. */
    if (data.peak >= 0) pass(data.peak, 0)
    const geo = new InstancedBufferGeometry()
    geo.setIndex([0, 1, 2, 0, 2, 3])
    geo.setAttribute('position', quad.getAttribute('position').clone())
    geo.setAttribute('aA', new InstancedBufferAttribute(new Float32Array(a), 4))
    geo.setAttribute('aB', new InstancedBufferAttribute(new Float32Array(b), 4))
    geo.instanceCount = a.length / 4
    ridges.geometry.dispose()
    ridges.geometry = geo

    const p: number[] = []
    if (n > 1) {
      const right = lay.x0 + (n - 1) * lay.dx
      const every = Math.max(3, 5 / pr)
      for (let x = lay.x0; x <= right; x += every) p.push(x, lay.axisY, 1.6, 0.3)
      for (const m of data.months)
        for (let k = 1; k <= 3; k++) p.push(lay.x0 + m.from * lay.dx, lay.axisY - k * 4, 1.4, 0.22)
    }
    const dotGeo = new BufferGeometry()
    dotGeo.setAttribute('aP', new BufferAttribute(new Float32Array(p), 4))
    // Positions come from aP; three still wants a 'position' to count vertices.
    dotGeo.setAttribute('position', new BufferAttribute(new Float32Array((p.length / 4) * 3), 3))
    dots.geometry.dispose()
    dots.geometry = dotGeo

    paintLabels()
  }

  /** The peak ridge's crest, in CSS px. */
  const crest = (): { x: number; y: number } => {
    const curve = curves[data.peak]
    let best = 0
    curve.forEach((h, i) => {
      if (h > curve[best]) best = i
    })
    return {
      x: lay.x0 + data.peak * lay.dx + (best / SAMPLES) * lay.ridgeW,
      y: lay.base - data.peak * lay.dy - curve[best] * lay.lift
    }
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
    monthsCanvas.width = Math.max(1, devW)
    monthsCanvas.height = bandH
    const mc = monthsCanvas.getContext('2d')
    if (mc !== null && n > 1) {
      mc.font = `600 ${Math.round(12 * pr)}px Archivo, sans-serif`
      mc.textAlign = 'center'
      mc.textBaseline = 'middle'
      mc.fillStyle = palette.text
      mc.globalAlpha = 0.6
      let right = -Infinity
      for (const m of data.months) {
        const x = (lay.x0 + m.from * lay.dx) * pr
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
        /* Above the crest, flipped left at the right edge, and pushed clear of
           any text line it lands on - sideways first, so it stays level with
           the crest it names rather than floating off above the headline. */
        const c = crest()
        let left = labelLeft(c.x * pr - w / 2, w, 0, devW - 10 * pr)
        const top = Math.max(8 * pr, (c.y - 26) * pr)
        for (const k of keeps)
          if (
            left < (k.r + 10) * pr &&
            left + w > (k.l - 10) * pr &&
            top < (k.b + 6) * pr &&
            top + h > (k.t - 6) * pr
          )
            left = labelLeft((k.r + 12) * pr, w, 0, devW - 10 * pr)
        peakMat.uniforms.uRect.value = [
          Math.round(Math.max(8 * pr, left)),
          Math.round(Math.max(8 * pr, top)),
          w,
          h
        ]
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
    /* The peak flashes as the sweep reaches it, not at a fixed moment: a late
       peak would otherwise flash before its ridge existed. */
    const at = data.peak >= 0 ? ((data.peak + 2) / (n + 4)) * SWEEP_MS : 0
    const flash = data.peak >= 0 && te > at ? Math.exp(-(te - at) / 300) : 0
    common.uSweep.value = te
    common.uHold.value = Math.max(0, te - INTRO_MS) / 1000
    common.uFlash.value = flash
    monthsMat.uniforms.uAlpha.value = pending ? 0 : smooth(200, 900, te) * 0.85
    peakMat.uniforms.uAlpha.value = pending ? 0 : smooth(at, at + 400, te)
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
      ridges.geometry.dispose()
      dots.geometry.dispose()
      quad.dispose()
      ridgeMat.dispose()
      dotMat.dispose()
      monthsMat.dispose()
      peakMat.dispose()
      monthsTex?.dispose()
      peakTex?.dispose()
    }
  }
}

export default week
