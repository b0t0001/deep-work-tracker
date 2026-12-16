/**
 * `week`: the year as a stack of audio waveforms, one per week, filling the
 * frame edge to edge.
 *
 * It used to be a filled area chart in perspective, and the user read it as
 * what it was: *"the audio waveform should stretch through the entire thing,
 * and i want a flyby of each waveform. i want it to look like audio, not an
 * integral."* Three things follow, and each is load-bearing:
 *
 * **It is two-sided.** An integral is one-sided - a body between a curve and
 * its baseline. A waveform oscillates symmetrically about a centre line. Each
 * week is drawn as dense vertical strands running up *and* down from its own
 * zero line, so the shape reads as a signal rather than as area. The strand
 * heights are that week's seven days (`ridgeCurve` x `ridgeHeight`) times a
 * deterministic jag computed in the vertex shader: the envelope is the data,
 * the jag is the carrier, exactly as a waveform drawn at this zoom is an
 * envelope full of oscillation. There is no fill.
 *
 * **Depth fades, it does not occlude.** sndpeek - the Princeton/CCRMA 3D
 * waterfall this is modelled on - pushes each older slice back and fades it,
 * and that is what keeps 53 traces from becoming a wire tangle without an
 * opaque body behind any of them. Far weeks are dimmer, thinner and more
 * transparent; near weeks are drawn last and their own strands write alpha, so
 * a near trace hides a far one across its own few pixels and nowhere else.
 *
 * **The stack spans the whole frame.** The old oblique march receded into a
 * wedge and left the top left empty. Every week now runs nearly the full
 * width, with only a slight skew left for depth, and the baselines climb from
 * just above the bottom edge to just below the top.
 *
 * Motion: the intro is a flyby. The camera opens tight on week 1 at the foot
 * of the stack and climbs with the reveal, widening to the resting view - one
 * eased parameter, so position and speed are continuous where it hands over.
 *
 * **The carrier scrolls; the envelope stays.** *"the audio waveform doesn't
 * seem to be moving at all because of the scale. i want more movement
 * horizontally, like an actual waveform. the height at the instant in time
 * should correspond to the hours worked"* (12/16/2026). It used to shimmer in
 * place, which at this zoom reads as still. Now the carrier - a real
 * oscillation plus bursts and a ragged edge - travels right to left through
 * each trace the way audio scrolls past a playhead, while the envelope at
 * each x stays that day's hours. The gold peak week scrolls fastest and
 * breathes hardest (`HERO_SPEED`); every other week moves at about a third of
 * it (`REST_SPEED`), so the hero is the thing moving.
 *
 * **No mask under the text - the art goes transparent there.** *"instead of
 * having such a dark mask under the text, just make the graphics behind it
 * more transparent"* (12/16/2026). It was a 150 px gradient to 3% around each
 * line, which read as a dark card. Now each measured line (`textLines`, the
 * line plus 2.5% W) takes the strands to `UNDER_TEXT` of their light, over a
 * short feather, and nothing else in the frame changes. `ctx.textBox` is the
 * fallback when measuring fails.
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
  Scene,
  ShaderMaterial,
  Vector4,
  NormalBlending,
  DoubleSide,
  CustomBlending,
  OneFactor,
  OneMinusSrcAlphaFactor
} from 'three'
import {
  MAX_LINES,
  flyby,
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
/** How long a skipped flyby takes to ease the rest of its move in. */
const SKIP_MS = 350
/** How hard the weekly heights are exaggerated. Above 1 pulls quiet weeks flat. */
const GAMMA = 1.25
/** The stack, as fractions of the frame: left edge, how far the origins skew. */
const X0 = 0.02
const ORIGIN_SPAN = 0.055
/** One trace's own width. x0 + span + this leaves the month names a gutter. */
const RIDGE_W = 0.845
/**
 * The band the stack is fitted into, as fractions of the frame: clear of the
 * progress bars above and of Back / 6 of 13 / Next below. The footer is
 * chrome, and the art stays out of it.
 */
const TOP_PAD = 0.03
const BOTTOM_PAD = 0.095
/**
 * Half the height of a full week's trace, against the span the zero lines
 * cover - about eight rows, so the biggest week towers without swallowing a
 * season. It is a ratio to the stack rather than to the frame because the
 * stack is then fitted to the band as a whole (see `layout`).
 */
const AMP = 0.137
/**
 * The most the carrier can lift a strand past its envelope. The bound has to
 * come from a trace's full excursion, not from its zero line: a trace is
 * symmetric, so the lowest point of the tallest one is what decides whether
 * the stack clips the bottom edge. It did.
 */
const JAG_CEIL = 1.1
/** Device px between strands. Close enough that a loud week reads as a band. */
const STRAND_GAP = 3
const MAX_COLS = 640
/** The magnification the flyby opens at, tight on the first week. */
const ZOOM = 3.6
/**
 * How far into the flyby the last week has been written. The reveal has to
 * outrun the camera by more than a screenful, or the half of the frame the
 * camera is heading into is still empty black.
 */
const REVEAL_BY = 0.7
/**
 * The feather, CSS px, outside a text line's rect over which the strands go
 * from full to `UNDER_TEXT`. Short, because the fade is shallow now: the old
 * 150 px gradient to 3% is what read as a dark card under the words.
 */
const MARGIN = 16
/**
 * What is left of the strands' light and alpha inside a text line's rect.
 * Set by measurement: the brightest pixel behind any line has to hold 4.5:1
 * against the cyan headline (`wrapped-story-check`). The fade is how faint the
 * art looks there; `UNDER_CAP` is what guarantees the contrast.
 */
const UNDER_TEXT = 0.6
/** The brightest any channel may be under a line, as written to the target. */
const UNDER_CAP = 0.36
/** Carrier scroll, strands a second: the peak week, and every other week. */
const HERO_SPEED = 26
const REST_SPEED = 8
const RESIZE_DEBOUNCE_MS = 160

const COMMON = /* glsl */ `
uniform vec2 uDev;      // drawing buffer, device px
uniform float uPr;
uniform vec4 uLay;      // x0, dx per week, week 0's zero line, dy per week (CSS px)
uniform vec4 uRidge;    // trace width, a full week's half-height (CSS px), weeks, peak
uniform float uProg;    // the flyby, 0 to 1
uniform float uFlash;
uniform float uJag;     // strands per trace, so one hash lands per strand
uniform float uMaskOn;  // the text fade, 0 until the text is about to arrive
uniform float uTime;    // seconds, for the scrolling carrier
uniform vec3 uView;     // the flyby camera: scale, centre x, centre y (device px)
uniform vec4 uKeep[${MAX_LINES}]; // text lines l, t, r, b (CSS px)
uniform float uKeepN;
uniform vec3 uCyan;
uniform vec3 uCobalt;
uniform vec3 uPink;
uniform vec3 uYellow;

vec3 yearHue(float t) {
  return t < 0.5 ? mix(uCyan, uCobalt, t * 2.0) : mix(uCobalt, uPink, t * 2.0 - 1.0);
}
/* 0 to 1 as the reveal reaches this week: the trace opens where it stands. */
float revealed(float w) {
  float head = min(1.0, uProg / ${REVEAL_BY}) * (uRidge.z + 4.0) - 2.0;
  float g = clamp(head - w, 0.0, 1.0);
  return g * g * (3.0 - 2.0 * g);
}
/* The flyby is a magnification about a travelling centre, in device px. */
vec4 toClip(vec2 dev) {
  vec2 p = (dev - uView.yz) * uView.x + uDev * 0.5;
  return vec4(p.x / uDev.x * 2.0 - 1.0, 1.0 - p.y / uDev.y * 2.0, 0.0, 1.0);
}
`

const MASK = /* glsl */ `
/* The strands go transparent inside each text line, over a short feather -
   the art itself fades, nothing is laid over it. */
float textMask(float margin) {
  vec2 p = vec2(gl_FragCoord.x, uDev.y - gl_FragCoord.y) / uPr;
  float m = 1.0;
  for (int i = 0; i < ${MAX_LINES}; i++) {
    if (float(i) >= uKeepN) break;
    vec4 k = uKeep[i];
    vec2 q = max(k.xy - p, p - k.zw);
    m = min(m, smoothstep(0.0, margin, length(max(q, 0.0))));
  }
  /* Off during the flyby, when there is no text to protect. */
  return mix(1.0, m, uMaskOn);
}
`

const RIDGE_VERT = /* glsl */ `
${COMMON}
attribute vec2 aA;      // position along the trace, 0-1, and the envelope there
attribute float aW;     // which week
varying vec3 vCol;
varying float vX;       // device px across the strand
varying float vY;       // -1 to 1 up the strand
varying float vPx;      // device px from the zero line
varying float vOp;

/* Hash without sine (Dave Hoskins): stable across drivers, no trig. */
float h11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}
/*
 * The carrier, scrolling. x is in strands and travels at speed strands a
 * second, so the whole pattern passes through the trace like audio past a
 * playhead; the envelope it is multiplied by stays put, because that is the
 * data. Three parts: a real oscillation (two beating sines, so crests travel
 * visibly), a slow term that bunches it into bursts and lulls, and a fast
 * hash for the ragged edge. Both noises interpolate between cells, so the
 * scroll is smooth rather than a step a strand.
 */
float jag(float u, float seed, float speed, float breath) {
  float x = u * uJag + seed * 311.0 + uTime * speed;
  float c = floor(x);
  float fast = mix(h11(c + 0.5), h11(c + 1.5), fract(x));
  float s = x * 0.055;
  float i = floor(s);
  float f = fract(s);
  f = f * f * (3.0 - 2.0 * f);
  float slow = mix(h11(i + seed * 7.0), h11(i + 1.0 + seed * 7.0), f);
  float osc = abs(0.62 * sin(x * 0.83) + 0.38 * sin(x * 0.31 + seed * 6.3));
  float pulse = 1.0 + breath * sin(uTime * 2.3 + seed * 6.3);
  return clamp((0.16 + 0.84 * (0.4 * osc + 0.35 * slow + 0.25 * fast)) * pulse, 0.0, ${JAG_CEIL.toFixed(2)});
}

void main() {
  float w = aW;
  float g = revealed(w);
  if (g <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float depth = uRidge.z > 1.0 ? w / (uRidge.z - 1.0) : 0.0;
  float seed = h11(w * 1.7 + 3.1);
  bool peak = uRidge.w >= 0.0 && abs(w - uRidge.w) < 0.5;
  float j = peak ? jag(aA.x, seed, ${HERO_SPEED.toFixed(1)}, 0.08) : jag(aA.x, seed, ${REST_SPEED.toFixed(1)}, 0.03);
  /* CSS px, and never nothing: a dead week stays in the stack as a flat line. */
  float amp = max(aA.y * j * uRidge.y * g, 0.55 / uPr);
  vec2 zero = vec2(uLay.x + w * uLay.y + aA.x * uRidge.x, uLay.z - w * uLay.w);
  float halfW = mix(1.05, 0.72, depth) * uPr;

  vec3 col = yearHue(depth) * mix(1.0, 0.42, depth);
  vOp = mix(0.95, 0.38, depth) * g;
  if (peak) {
    col = uYellow * (1.35 + 2.2 * uFlash);
    vOp = 0.85 * g;
    halfW *= 1.25;
  }
  vCol = col * g;

  vX = position.x * halfW;
  vY = position.y;
  vPx = position.y * amp * uPr;
  gl_Position = toClip(zero * uPr + vec2(vX, vPx));
}
`

const RIDGE_FRAG = /* glsl */ `
${COMMON}
${MASK}
varying vec3 vCol;
varying float vX;
varying float vY;
varying float vPx;
varying float vOp;
void main() {
  float core = exp(-vX * vX / (2.0 * 0.85 * 0.85));
  /* A waveform's light is at its crests and on its zero line; the inside of
     the band is dimmer than its own outline, which is what tells it from a
     filled body. */
  float edge = smoothstep(0.66, 1.0, abs(vY)) * 0.85;
  float zero = exp(-vPx * vPx / 9.0) * 0.5;
  float lum = 0.26 + edge + zero;
  float hot = max(vCol.r, max(vCol.g, vCol.b));
  vec3 rgb = vCol * core * lum + vec3(core * core * 0.2 * hot * (edge + zero));
  float occl = clamp(0.6 + edge * 0.6, 0.0, 1.0) * core * vOp;
  float m = textMask(${MARGIN.toFixed(1)});
  vec4 c = vec4(rgb, occl) * mix(${UNDER_TEXT.toFixed(2)}, 1.0, m);
  /* Under a line no strand may be brighter than CAP times its own alpha.
     Blended premultiplied-over, a pile of such strands can never pass CAP
     either, however many cross the line - a plain fade cannot promise that,
     and the peak week's crossings are where it failed. */
  float cap = mix(${UNDER_CAP.toFixed(3)}, 64.0, m);
  c.rgb = min(c.rgb, vec3(cap * c.a));
  gl_FragColor = c;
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

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x))
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

const week: SceneFactory = (ctx) => {
  const { renderer, palette, textBox } = ctx
  const hues = palette.hues
  const data = weekRidges(ctx.rows, ctx.year)
  const n = data.weeks.length
  /** Each week's height, 0-1 against the biggest week. Size, not shape. */
  const amps = data.weeks.map((w) => ridgeHeight(w.hours, data.topHours, GAMMA))

  let width = ctx.width
  let height = ctx.height

  const camera = new OrthographicCamera()
  const scene = new Scene()

  const common = {
    uDev: { value: [1, 1] },
    uPr: { value: 1 },
    uLay: { value: [0, 1, 0, 1] },
    uRidge: { value: [1, 1, Math.max(1, n), data.peak] },
    uProg: { value: 0 },
    uFlash: { value: 0 },
    uJag: { value: 256 },
    uMaskOn: { value: 0 },
    uTime: { value: 0 },
    uView: { value: [1, 0, 0] },
    uKeep: { value: Array.from({ length: MAX_LINES }, () => new Vector4()) },
    uKeepN: { value: 0 },
    uCyan: { value: shaderColor(hues.cyan) },
    uCobalt: { value: shaderColor(hues.cobalt).lerp(shaderColor(hues.cyan), 0.12) },
    uPink: { value: shaderColor(hues.pink) },
    uYellow: { value: shaderColor(hues.yellow) }
  }

  const ridgeMat = new ShaderMaterial({
    uniforms: common,
    vertexShader: RIDGE_VERT,
    fragmentShader: RIDGE_FRAG,
    side: DoubleSide,
    /* Premultiplied: a strand adds its own light and hides what is behind it
       over its own few pixels, which is the only occluder in the picture. */
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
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

  const ridges = new Mesh(new InstancedBufferGeometry(), ridgeMat)
  const monthsQuad = new Mesh(quad, monthsMat)
  const peakQuad = new Mesh(quad, peakMat)
  for (const m of [ridges, monthsQuad, peakQuad]) {
    m.frustumCulled = false
    scene.add(m)
  }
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
  const lay = { x0: 0, dx: 1, base: 0, dy: 1, ridgeW: 1, lift: 1, gutter: 0 }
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
    /* Each line's own rect (the line plus 2.5% W), never their union: the
       headline is short and the detail line is long, and one rectangle over
       both would fade art no text is on. */
    keeps.forEach((k, i) => common.uKeep.value[i].set(k.l, k.t, k.r, k.b))
    common.uKeepN.value = keeps.length

    lay.x0 = width * X0
    lay.dx = (width * ORIGIN_SPAN) / Math.max(1, n - 1)
    lay.ridgeW = width * RIDGE_W
    /* Fit the stack to the band by its traces' **excursions**, not by its zero
       lines. Each trace runs as far below its own zero line as above it, so a
       stack laid out on its zero lines puts the tallest week's lower half off
       the bottom edge - which is what it was doing. In stack units a week sits
       at `z`, 1 at the foot and 0 at the head, and reaches `AMP * amp * ceiling`
       either side; the lowest and highest points of the whole year are then
       mapped onto the band. */
    const top = height * TOP_PAD
    const bot = height * (1 - BOTTOM_PAD)
    let loZ = 0
    let hiZ = 1
    amps.forEach((a, w) => {
      const z = n > 1 ? 1 - w / (n - 1) : 0.5
      const e = AMP * a * JAG_CEIL
      loZ = Math.min(loZ, z - e)
      hiZ = Math.max(hiZ, z + e)
    })
    const scale = (bot - top) / Math.max(1e-6, hiZ - loZ)
    lay.base = top + (1 - loZ) * scale
    lay.dy = scale / Math.max(1, n - 1)
    lay.lift = AMP * scale
    lay.gutter = width * (X0 + ORIGIN_SPAN + RIDGE_W) + 12
    common.uLay.value = [lay.x0, lay.dx, lay.base, lay.dy]
    common.uRidge.value = [lay.ridgeW, lay.lift, Math.max(1, n), data.peak]
  }

  /** The strands of one trace, and the envelope they are drawn against. */
  let cols = 0
  let curves: number[][] = []

  /* The strand geometry and the labels. Rebuilt when the size settles. */
  const build = (): void => {
    cols = Math.max(
      80,
      Math.min(MAX_COLS, Math.round((lay.ridgeW * common.uPr.value) / STRAND_GAP))
    )
    curves = data.weeks.map((w, i) => ridgeCurve(w.days, cols).map((h) => h * amps[i]))
    /* Farthest week first: instances draw in order, so a near trace's strands
       land over a far one's. Depth also fades and thins them (sndpeek). */
    const order: number[] = []
    for (let w = n - 1; w >= 0; w--) order.push(w)
    /* The biggest week once more, over everything: it is the week the slide is
       about, and it must stay legible wherever in the year it fell. */
    if (data.peak >= 0) order.push(data.peak)

    const count = order.length * cols
    const a = new Float32Array(count * 2)
    const b = new Float32Array(count)
    let i = 0
    for (const w of order) {
      const curve = curves[w]
      for (let s = 0; s < cols; s++) {
        a[i * 2] = s / cols
        a[i * 2 + 1] = curve[s]
        b[i] = w
        i++
      }
    }
    const geo = new InstancedBufferGeometry()
    geo.setIndex([0, 1, 2, 0, 2, 3])
    geo.setAttribute('position', quad.getAttribute('position').clone())
    geo.setAttribute('aA', new InstancedBufferAttribute(a, 2))
    geo.setAttribute('aW', new InstancedBufferAttribute(b, 1))
    geo.instanceCount = count
    ridges.geometry.dispose()
    ridges.geometry = geo
    common.uJag.value = cols

    paintLabels()
  }

  /** The peak trace's crest - the top of its envelope - in CSS px. */
  const crest = (): { x: number; y: number } => {
    const curve = curves[data.peak] ?? [0]
    let best = 0
    for (let i = 0; i < cols; i++) if (curve[i] > curve[best]) best = i
    return {
      x: lay.x0 + data.peak * lay.dx + (best / cols) * lay.ridgeW,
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

    /* The months ride the stack, in the gutter past the right-hand end of the
       traces, each level with the week it begins. A row along the bottom
       cannot say this: x means a day within a week, not a week of the year. */
    const font = `600 ${Math.round(13 * pr)}px Archivo, sans-serif`
    const probe = document.createElement('canvas').getContext('2d')
    const rowH = 20
    const marks: { name: string; x: number; y: number; w: number }[] = []
    if (probe !== null && n > 1) {
      probe.font = font
      let lastY = Infinity
      for (const m of data.months) {
        const y = lay.base - m.from * lay.dy
        if (lastY - y < rowH) continue
        const w = probe.measureText(m.name).width / pr
        const x = lay.gutter
        if (x + w > width - 6) continue
        if (
          keeps.some(
            (k) => x < k.r + 8 && x + w > k.l - 8 && y + rowH / 2 > k.t && y - rowH / 2 < k.b
          )
        )
          continue
        marks.push({ name: m.name, x, y, w })
        lastY = y
      }
    }
    if (marks.length > 0) {
      const box = {
        l: Math.min(...marks.map((m) => m.x)),
        t: Math.min(...marks.map((m) => m.y)) - rowH / 2,
        r: Math.max(...marks.map((m) => m.x + m.w)) + 2,
        b: Math.max(...marks.map((m) => m.y)) + rowH / 2
      }
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.ceil((box.r - box.l) * pr))
      canvas.height = Math.max(1, Math.ceil((box.b - box.t) * pr))
      const mc = canvas.getContext('2d')
      if (mc !== null) {
        mc.font = font
        mc.textBaseline = 'middle'
        mc.fillStyle = palette.text
        mc.globalAlpha = 0.65
        for (const m of marks)
          mc.fillText(m.name, Math.round((m.x - box.l) * pr), Math.round((m.y - box.t) * pr))
        monthsTex = texture(canvas)
      }
      monthsMat.uniforms.uRect.value = [
        Math.round(box.l * pr),
        Math.round(box.t * pr),
        canvas.width,
        canvas.height
      ]
    }
    monthsMat.uniforms.uTex.value = monthsTex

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
        const top = Math.max(8 * pr, (c.y - 34) * pr)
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

  /** The flyby's camera at progress `p`, in device px - see `flyby`. */
  const view = (p: number): [number, number, number] => {
    const pr = common.uPr.value
    const f = flyby(p, n, ZOOM, {
      width,
      height,
      base: lay.base,
      dy: lay.dy,
      x0: lay.x0,
      dx: lay.dx,
      ridgeW: lay.ridgeW
    })
    return [f.scale, f.cx * pr, f.cy * pr]
  }

  /* Where the flyby had got to when the click came, and when that was. */
  let skipFrom: number | null = null
  let skipAt = 0
  let lastT = 0
  let pending = false
  /** The flyby at `t` ms: the planned move, or the rest of it over 350 ms. */
  const progress = (t: number): number =>
    skipFrom === null
      ? clamp01(t / INTRO_MS)
      : skipFrom + (1 - skipFrom) * smooth(0, 1, (t - skipAt) / SKIP_MS)

  const draw = (t: number, p: number): void => {
    /* The peak flashes as the reveal reaches it, not at a fixed moment: a late
       peak would otherwise flash before its trace existed. */
    const at = data.peak >= 0 ? (REVEAL_BY * (data.peak + 2)) / (n + 4) : 0
    const flash = data.peak >= 0 && p > at ? Math.exp((-(p - at) * INTRO_MS) / 300) : 0
    common.uProg.value = p
    common.uTime.value = t / 1000
    common.uFlash.value = flash
    common.uView.value = view(p)
    common.uMaskOn.value = smooth(0.72, 1, p)
    monthsMat.uniforms.uAlpha.value = pending ? 0 : smooth(0.86, 1, p) * 0.85
    peakMat.uniforms.uAlpha.value = pending ? 0 : smooth(0.86, 1, p)
    renderer.render(scene, camera)
  }

  let timer: ReturnType<typeof setTimeout> | null = null

  return {
    introMs: INTRO_MS,
    frame(t: number): void {
      lastT = t
      draw(t, progress(t))
    },
    still(): void {
      draw(INTRO_MS + 6000, 1)
    },
    skipIntro(): void {
      if (skipFrom !== null) return
      skipFrom = progress(lastT)
      skipAt = lastT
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
      quad.dispose()
      ridgeMat.dispose()
      monthsMat.dispose()
      peakMat.dispose()
      monthsTex?.dispose()
      peakTex?.dispose()
    }
  }
}

export default week
