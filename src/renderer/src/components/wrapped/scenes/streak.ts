/**
 * `streak`: steel wool spun into a long-exposure orb, one loop per streak day.
 *
 * Ported from the motion prototype (`notes/wrapped-frames/proto/08-streak.html`)
 * and kept as it was - *"geniunely looks electrifying"*. It is a 2D canvas
 * simulation, not a three.js scene: a long exposure is an accumulation, every
 * spark path drawn once and never redrawn, and a canvas is exactly that. The
 * canvas reaches the host as one texture on one fullscreen quad, drawn through
 * the host's renderer.
 *
 * The sim runs on fixed 1/60 s steps up to the host's clock, so a dropped frame
 * is caught up rather than slowing the burn. It is seeded, so a replay, a
 * resize (which replays to where it was) and a capture are the same burn.
 *
 * The composition is laid out in a space 900 units tall and as wide as the
 * window's aspect allows, so the orb keeps its place right of the text.
 */
import {
  CanvasTexture,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector4
} from 'three'
import { streakDays } from '@shared/wrappedScenes/streak'
import { TEXT_LINES, capFor, lineRects, placeRects } from '../contrast'
import type { SceneContext, WrappedScene } from '../scene'
import { DURATION_MS } from '../transitions/match'

const LH = 900
const T_IN = 0.15
const T_LOOPS = 0.75
const LOOP_BASE_S = 0.165
/** Longest the loops may take in all, so a 365-day streak is not a minute-long intro. */
const LOOPS_MAX_S = 6
const G = 950
const DRAG = 0.95
const DT = 1 / 60
/**
 * Seconds the burn waits before it starts: the transition in, plus a beat for
 * it to load. The scene's clock starts as the move does, and the burn's first
 * second - the wool lighting and the first loops - used to be spent zoomed in
 * behind it, so the slide opened on an orb already spinning.
 */
const HOLD = DURATION_MS / 1000 + 0.1
/**
 * The exposure is drawn at most one device pixel per layout unit, however
 * large the window - the scale a 1150x700 window already draws at.
 *
 * This is the one thing that keeps the slide inside its frame budget, and it
 * is a cap on *pixels* rather than on any one pass, because every pass here is
 * proportional to them. Measured on the whole story at 2560x1440, where the
 * canvases were 3200x1800: a GPU-synced frame cost 1,040 ms against 6 ms at
 * 1150x700, and a per-phase probe found no single culprit - the simulation's
 * strokes, the ground's multiply, the four full-screen composites and the
 * canvas-to-texture upload each scaled with the pixel count, and the
 * undrained cost was 13x the drained one, which is the 2D canvases thrashing
 * once the scene holds ~68 MB of them. Even with every 2D pass made free, the
 * upload alone is 4.5 ms a megapixel: 24 ms at 3200x1800. A long exposure
 * cannot be accumulated on a canvas that size and moved to the GPU 60 times a
 * second, so the answer is a smaller canvas, not a cheaper pass.
 *
 * Nothing in the composition is resolution-dependent - it is laid out in a
 * 900-unit space and made of soft light - so the quad's linear magnification
 * costs sharpness and nothing else. Raising this is the knob to turn if a
 * future machine can afford it; lowering it below 1 would soften the spark
 * cores, which are a layout unit across.
 */
const MAX_PX_PER_UNIT = 1
const CAP = 9000
const NA = 5
const MAX_STEPS = 24

/** A linear luminance as the sRGB value that carries it. */
const encodeSrgb = (x: number): number =>
  x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v)

type Rgb = [number, number, number]
function parse(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const mix = (a: Rgb, b: Rgb, k: number): Rgb => [
  Math.round(lerp(a[0], b[0], k)),
  Math.round(lerp(a[1], b[1], k)),
  Math.round(lerp(a[2], b[2], k))
]
const css = (c: Rgb): string => `rgb(${c[0]},${c[1]},${c[2]})`
const rgba = (c: Rgb, a: number): string => `rgba(${c[0]},${c[1]},${c[2]},${a})`

/*
 * The exposure, with the light right under each line of text capped at what 4.5:1 allows.
 *
 * A cap, not a mask: a pixel already below the cap is left exactly as it was, so the dark
 * between the strands is untouched and there is no region with an edge. Only a strand bright
 * enough to swallow the type is pulled down, and it carries on through the words rather than
 * ending at them. Dimming the sparks themselves instead drew a black rectangle, which is what
 * the user could see.
 */
const FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec4 uRects[3];
uniform float uCaps[3];
uniform float uPR;
void main() {
  vec3 c = texture2D(uTex, vUv).rgb;
  vec2 px = gl_FragCoord.xy;
  vec3 l = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
  float L = dot(l, vec3(0.2126, 0.7152, 0.0722));
  /*
   * The pixel's luminance back in sRGB, which is the space the scaling has to
   * happen in: scaling c by uCaps[i] / eL lands a grey pixel on exactly the
   * capped luminance, because that is the value whose encoding is uCaps[i].
   *
   * It was pow(cap / L, 1.0 / 2.4), which drops sRGB's 0.055 offset and left
   * a fully capped pixel 40% brighter than the cap - measured: a white-hot
   * spark behind the orange headline capped to 0.0547 instead of 0.0392 and
   * read 4.26:1, which is what the story check reported. Exactly: 4.99:1.
   * It is also cheaper, one pow a fragment rather than one per line.
   */
  float eL = L <= 0.0031308 ? 12.92 * L : 1.055 * pow(L, 1.0 / 2.4) - 0.055;
  eL = max(eL, 1e-4);
  float k = 1.0;
  for (int i = 0; i < 3; i++) {
    vec4 r = uRects[i];
    vec2 q = max(max(r.xy - px, px - r.zw), 0.0);
    float w = 1.0 - smoothstep(4.0 * uPR, 20.0 * uPR, length(q));
    float ki = min(1.0, uCaps[i] / eL);
    k = min(k, mix(1.0, ki, w));
  }
  gl_FragColor = vec4(c * k, 1.0);
}
`
const VERT = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`

interface Loop {
  h: number
  u: number[]
  v: number[]
  a0: number
  b: number
  sparks: number
  dir: number
}

interface Ember {
  x: number
  y: number
  vx: number
  vy: number
  heat: number
  trail: number[]
  land: number
}

function canvas2d(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  const g = c.getContext('2d')
  if (g === null) throw new Error('2D canvas unavailable')
  return [c, g]
}

/** Finished stills by size and hours, so a second reduced-motion visit costs a blit. */
const STILLS = new Map<string, HTMLCanvasElement>()
const STILLS_MAX = 3

export default function streakScene(context: SceneContext): WrappedScene {
  const { renderer, palette } = context
  const HOURS = streakDays(context.slide.chart)
  const MEAN_H = HOURS.reduce((a, b) => a + b, 0) / HOURS.length || 1
  const LOOP_S = Math.min(LOOP_BASE_S, LOOPS_MAX_S / Math.max(1, HOURS.length))
  const T_BURST = T_LOOPS + HOURS.length * LOOP_S + 0.05

  // Colours: tints and shades of the palette's orange and yellow, burning to white.
  const ORANGE = parse(palette.hues.orange)
  const YELLOW = parse(palette.hues.yellow)
  const WHITE: Rgb = [255, 255, 255]
  const NIGHT = parse(palette.background)
  const HEAT_RGB: Rgb[] = [
    [ORANGE[0] * 0.54, ORANGE[1] * 0.42, ORANGE[2] * 0.39].map(Math.round) as Rgb,
    [ORANGE[0] * 0.71, ORANGE[1] * 0.57, ORANGE[2] * 0.52].map(Math.round) as Rgb,
    [ORANGE[0] * 0.88, ORANGE[1] * 0.77, ORANGE[2] * 0.71].map(Math.round) as Rgb,
    ORANGE,
    mix(ORANGE, YELLOW, 0.29),
    mix(ORANGE, YELLOW, 0.61),
    YELLOW,
    mix(YELLOW, WHITE, 0.36),
    mix(YELLOW, WHITE, 0.62)
  ]
  const HEAT = HEAT_RGB.map(css)
  const NH = HEAT.length
  const CORE = mix(YELLOW, WHITE, 0.92)
  const CORE_CSS = css(CORE)
  const RING_BAND: Array<[number, string, number]> = [
    [16, css(ORANGE), 0.022],
    [6, css(mix(ORANGE, YELLOW, 0.55)), 0.06],
    [2.6, css(HEAT_RGB[7]), 0.2],
    [1.1, CORE_CSS, 0.55]
  ]

  // --- everything below is rebuilt by build() ---
  let W = 0
  let H = 0
  let LW = 0
  let S = 1
  let DPR = 1
  let CX = 0
  let CY = 0
  let R = 0
  let GB = 0
  let GH = 0

  let seed = 99
  const rnd = (): number => {
    seed ^= seed << 13
    seed >>>= 0
    seed ^= seed >>> 17
    seed ^= seed << 5
    seed >>>= 0
    return seed / 4294967296
  }

  let view: HTMLCanvasElement
  let vx2: CanvasRenderingContext2D
  let acc: HTMLCanvasElement
  let ax: CanvasRenderingContext2D
  let bloom: HTMLCanvasElement
  let bx: CanvasRenderingContext2D
  let rock: HTMLCanvasElement
  let glight: HTMLCanvasElement
  let lx: CanvasRenderingContext2D
  let gcomp: HTMLCanvasElement
  let gx: CanvasRenderingContext2D
  let texture: CanvasTexture
  const glow = (() => {
    const [c, g] = canvas2d(128, 128)
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
    r.addColorStop(0, rgba(CORE, 1))
    r.addColorStop(0.12, rgba(mix(ORANGE, YELLOW, 0.8), 0.75))
    r.addColorStop(0.4, rgba(ORANGE, 0.28))
    r.addColorStop(1, rgba(ORANGE, 0))
    g.fillStyle = r
    g.fillRect(0, 0, 128, 128)
    return c
  })()

  const rects = TEXT_LINES.map(() => new Vector4(-1e4, -1e4, -1e4, -1e4))
  const material = new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uTex: { value: null },
      uRects: { value: rects },
      uCaps: {
        // Encoded, because the shader divides encoded values: see eL there.
        value: [
          capFor(palette.headline, 1),
          capFor(palette.text, 1),
          capFor(palette.text, 0.75)
        ].map(encodeSrgb)
      },
      uPR: { value: 1 }
    },
    depthTest: false,
    depthWrite: false
  })
  const geometry = new PlaneGeometry(2, 2)
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  const quad = new Scene()
  quad.add(mesh)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

  const gy = (x: number): number =>
    712 + 20 * Math.sin(x / 260 + 0.7) + 8 * Math.sin(x / 97 + 2) + 3 * Math.sin(x / 31)

  // sparks, structure of arrays
  const Sx = new Float32Array(CAP)
  const Sy = new Float32Array(CAP)
  const Svx = new Float32Array(CAP)
  const Svy = new Float32Array(CAP)
  const Sheat = new Float32Array(CAP)
  const Sage = new Float32Array(CAP)
  const Sdec = new Float32Array(CAP)
  const Szo = new Float32Array(CAP)
  const Sgen = new Uint8Array(CAP)
  const Sbn = new Uint8Array(CAP)
  const Ssk = new Uint8Array(CAP)
  const f32 = [Sx, Sy, Svx, Svy, Sheat, Sage, Sdec, Szo]
  const u8 = [Sgen, Sbn, Ssk]
  let N = 0

  let loops: Loop[] = []
  let t = 0
  let head: [number, number] | null = null
  let flash = 0
  let emitAcc = 0
  let lastLoop = -1
  let lastA = 0
  let smearX = 0
  let bloomDirty = false
  let groundDirty = true
  let emberClock = 0
  const embers: Ember[] = []
  const bucket: number[][] = Array.from({ length: NH * NA }, () => [])
  let simT = 0

  const stamp = (
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    a: number
  ): void => {
    c.globalAlpha = a
    c.drawImage(glow, x - w / 2, y - h / 2, w, h)
    c.globalAlpha = 1
  }

  function spark(
    x: number,
    y: number,
    vx: number,
    vy: number,
    heat: number,
    dec: number,
    gen: number
  ): void {
    if (N >= CAP) return
    Sx[N] = x
    Sy[N] = y
    Svx[N] = vx
    Svy[N] = vy
    Sheat[N] = heat
    Sage[N] = 0
    Sdec[N] = dec
    Szo[N] = gen === 1 ? 0 : rnd() * rnd() * 45
    Sgen[N] = gen
    Sbn[N] = 0
    Ssk[N] = 0
    N++
  }

  function buildRock(): void {
    const w = rock.width
    const h = rock.height
    const g = rock.getContext('2d')
    if (g === null) return
    const img = g.createImageData(w, h)
    const d = img.data
    const P = new Float32Array(256 * 256)
    for (let i = 0; i < P.length; i++) P[i] = rnd()
    const at = (x: number, y: number): number => P[((y & 255) << 8) | (x & 255)]
    const sm = (k: number): number => k * k * (3 - 2 * k)
    const n = (x: number, y: number): number => {
      const xi = Math.floor(x)
      const yi = Math.floor(y)
      const xf = sm(x - xi)
      const yf = sm(y - yi)
      const a = at(xi, yi)
      const b = at(xi + 1, yi)
      const c = at(xi, yi + 1)
      const e = at(xi + 1, yi + 1)
      return a + (b - a) * xf + (c - a) * yf + (a - b - c + e) * xf * yf
    }
    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        const x = px / (DPR * S)
        const y = py / (DPR * S) + GB
        const dep = y - gy(x)
        const i = (py * w + px) * 4
        d[i + 3] = 255
        if (dep < 0) continue // sky reflects nothing
        const s = 1 + dep / 70 // perspective: texture compresses toward the horizon
        let v =
          0.5 * n((x / 38 / s) * 2, y / 9) +
          0.3 * n((x / 13 / s) * 2, y / 4) +
          0.2 * n(x / 4 / s, y / 2)
        v = Math.pow(v, 1.6) * 1.5 + (dep < 3 ? 0.6 : 0) // pebbles, and a lit lip on the edge
        d[i] = clamp(v * 255, 0, 255)
        d[i + 1] = clamp(v * 222, 0, 255)
        d[i + 2] = clamp(v * 196, 0, 255)
      }
    }
    g.putImageData(img, 0, 0)
  }

  /** (Re)allocate every canvas for a drawing size and lay the composition out. */
  function build(width: number, height: number, carry = false): void {
    const oldLW = LW
    const oldAcc = carry ? acc : undefined
    const oldGlight = carry ? glight : undefined
    for (const c of [view, acc, bloom, rock, glight, gcomp] as Array<
      HTMLCanvasElement | undefined
    >) {
      // release the backing store now, except the exposure being carried over
      if (c !== undefined && c !== oldAcc && c !== oldGlight) c.width = c.height = 0
    }
    W = Math.max(2, width)
    H = Math.max(2, height)
    // One device pixel per layout unit at most: see MAX_PX_PER_UNIT.
    DPR = Math.min(renderer.getPixelRatio(), (MAX_PX_PER_UNIT * LH) / H)
    S = H / LH
    LW = W / S
    CX = 0.678 * LW
    CY = 425
    R = 158
    GB = 650
    GH = LH - GB
    const pw = Math.round(W * DPR)
    const ph = Math.round(H * DPR)
    ;[view, vx2] = canvas2d(pw, ph)
    ;[acc, ax] = canvas2d(pw, ph)
    ;[bloom, bx] = canvas2d(pw / 4, ph / 4)
    ;[rock] = canvas2d(pw, GH * S * DPR)
    ;[glight, lx] = canvas2d(LW, GH)
    ;[gcomp, gx] = canvas2d(pw, GH * S * DPR)
    texture?.dispose()
    texture = new CanvasTexture(view)
    texture.minFilter = LinearFilter
    texture.generateMipmaps = false
    material.uniforms.uTex.value = texture
    if (oldAcc === undefined || oldGlight === undefined) {
      reset()
      return
    }
    // Carry the exposure over, scaled: soft for a moment, and new light paints at full resolution.
    const keep = seed
    seed = 7
    buildRock() // the same rock at the new size
    seed = keep
    ax.drawImage(oldAcc, 0, 0, acc.width, acc.height)
    lx.drawImage(oldGlight, 0, 0, LW, GH)
    ax.setTransform(DPR * S, 0, 0, DPR * S, 0, 0)
    oldAcc.width = oldAcc.height = oldGlight.width = oldGlight.height = 0
    const k = LW / oldLW
    for (let i = 0; i < N; i++) Sx[i] *= k
    for (const e of embers) {
      e.x *= k
      e.trail = e.trail.map((v, j) => (j % 2 === 0 ? v * k : v))
    }
    smearX *= k
    groundDirty = true
    bloomDirty = true
  }

  function reset(): void {
    seed = 99
    t = 0
    simT = 0
    N = 0
    head = null
    flash = 0
    emitAcc = 0
    lastLoop = -1
    smearX = 0
    emberClock = 0
    embers.length = 0
    seed = 7
    buildRockAndLoops()
    seed = 99
    ax.setTransform(1, 0, 0, 1, 0, 0)
    ax.clearRect(0, 0, acc.width, acc.height)
    ax.setTransform(DPR * S, 0, 0, DPR * S, 0, 0)
    lx.clearRect(0, 0, LW, GH)
    bx.clearRect(0, 0, bloom.width, bloom.height)
    groundDirty = true
    bloomDirty = false
  }

  function buildRockAndLoops(): void {
    buildRock()
    loops = HOURS.map((h, i) => {
      const tilt =
        i < 6 ? ((3 + i * 2.5) * Math.PI) / 180 : ((14 + 58 * Math.pow(rnd(), 0.8)) * Math.PI) / 180
      const ph = i * 2.39996 + rnd() * 0.4
      const n = [Math.sin(tilt) * Math.cos(ph), Math.sin(tilt) * Math.sin(ph), Math.cos(tilt)]
      let u = [-n[1], n[0], 0]
      const ul = Math.hypot(u[0], u[1]) || 1
      u = ul < 1e-3 ? [1, 0, 0] : [u[0] / ul, u[1] / ul, 0]
      const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]
      return {
        h,
        u,
        v,
        a0: rnd() * 6.283,
        b: 0.42 + 0.58 * Math.sqrt(h / 12),
        sparks: Math.max(1, Math.round((14 + (50 * h) / MEAN_H) * (LOOP_S / LOOP_BASE_S))), // same spark rate however many days
        dir: i % 3 === 2 ? -1 : 1
      }
    })
  }

  const tmp = new Float64Array(6)
  function P3(L: Loop, a: number, out: Float64Array): void {
    // point on loop at angle a, projected with a little perspective
    const c = Math.cos(a)
    const s = Math.sin(a)
    const x = (L.u[0] * c + L.v[0] * s) * R
    const y = (L.u[1] * c + L.v[1] * s) * R
    const z = (L.u[2] * c + L.v[2] * s) * R
    const f = 1500 / (1500 - z)
    out[0] = CX + x * f
    out[1] = CY - y * f
    out[2] = z
    out[3] = -L.u[0] * s + L.v[0] * c
    out[4] = -L.u[1] * s + L.v[1] * c
    out[5] = -L.u[2] * s + L.v[2] * c
  }

  // the moving wool: a bright line of the ring, drawn once into the exposure
  function strokeRing(pts: number[], b: number): void {
    ax.globalCompositeOperation = 'lighter'
    ax.lineCap = 'round'
    ax.lineJoin = 'round'
    for (const [w, col, a] of RING_BAND) {
      ax.strokeStyle = col
      ax.globalAlpha = a * b
      ax.lineWidth = w
      ax.beginPath()
      for (let k = 0; k < pts.length; k += 2) {
        if (k) ax.lineTo(pts[k], pts[k + 1])
        else ax.moveTo(pts[k], pts[k + 1])
      }
      ax.stroke()
    }
    ax.globalAlpha = 1
  }

  function smear(x0: number, x1: number, b: number): void {
    // where the burn moved sideways: a soft horizontal band of light
    ax.globalCompositeOperation = 'lighter'
    const step = 6 * Math.sign(x1 - x0) || 6
    for (let x = x0; step > 0 ? x < x1 : x > x1; x += step) {
      const y = CY + Math.sin(x / 90) * 3
      stamp(ax, x, y, 90, 34, 0.07 * b)
      stamp(ax, x, y, 30, 7, 0.22 * b)
    }
  }

  function throwSpark(px: number, py: number, vx: number, vy: number, hot: number): void {
    // one in ten is a heavier bead that burns all the way down: the long bright arches
    if (rnd() < 0.1) spark(px, py, vx * 0.95, vy * 1.05, 1, 0.15 + rnd() * 0.1, 2)
    else spark(px, py, vx, vy, hot, 0.3 + rnd() * 0.38, 0)
  }

  function stepBurn(dt: number): void {
    // ignition and the swing in from the left
    if (t >= T_IN && t < T_LOOPS) {
      const k = (t - T_IN) / (T_LOOPS - T_IN)
      const x = lerp(CX - 400, CX - R * 0.2, k * k * (3 - 2 * k))
      if (!head) smearX = x
      smear(smearX, x, 0.2 + 0.8 * k)
      smearX = x
      head = [x, CY]
      if (rnd() < k) throwSpark(x, CY, (rnd() - 0.3) * 500, -200 - rnd() * 700, 1)
    }
    // loops
    const li = Math.floor((t - T_LOOPS) / LOOP_S)
    if (t >= T_LOOPS && li < loops.length) {
      const L = loops[li]
      const k = (t - T_LOOPS) / LOOP_S - li
      if (li !== lastLoop) {
        lastLoop = li
        lastA = L.a0
        emitAcc = 0
      }
      const a1 = L.a0 + L.dir * (k * 6.283 + 0.25) // a little overlap closes each loop
      const pts: number[] = []
      const steps = Math.max(2, Math.ceil(Math.abs(a1 - lastA) / 0.04))
      for (let s = 0; s <= steps; s++) {
        P3(L, lerp(lastA, a1, s / steps), tmp)
        pts.push(tmp[0], tmp[1])
      }
      strokeRing(pts, L.b)
      // the orb lights the ground beneath it
      stamp(lx, CX + (rnd() - 0.5) * 160, gy(CX) - GB + 22, 1000, 140, 0.006 * L.b)
      groundDirty = true
      // spark shower for this day, thrown off tangent
      emitAcc += (L.sparks * dt) / LOOP_S
      while (emitAcc >= 1) {
        emitAcc--
        const a = lerp(lastA, a1, rnd())
        P3(L, a, tmp)
        const sp = 340 + Math.pow(rnd(), 0.8) * 780
        const rad = (rnd() * 0.6 - 0.1) * sp
        const rx = (tmp[0] - CX) / R
        const ry = (tmp[1] - CY) / R
        const vx = L.dir * tmp[3] * sp + rx * rad + (rnd() - 0.5) * 140
        let vy = -L.dir * tmp[4] * sp + ry * rad + (rnd() - 0.5) * 140
        if (vy > 0 && rnd() < 0.45) vy = -vy * 0.8 // most of the shower climbs
        throwSpark(tmp[0], tmp[1], vx, vy, 0.85 + 0.15 * L.b)
      }
      lastA = a1
      P3(L, a1, tmp)
      head = [tmp[0], tmp[1]]
    }
    // final burst: the wool flung out to the right, the whole rim letting go
    if (t >= T_BURST && flash === 0) {
      flash = 1
      for (let i = 0; i < 800; i++) {
        const a = rnd() * 6.283
        const px = CX + Math.cos(a) * R * (0.85 + rnd() * 0.2)
        const py = CY - Math.sin(a) * R * (0.85 + rnd() * 0.2)
        const sp = 400 + Math.pow(rnd(), 0.7) * 850
        const ta = a + (Math.PI / 2) * (rnd() < 0.5 ? 1 : -1) * (0.3 + rnd() * 0.7)
        const vx = Math.cos(ta) * sp * 0.6 + Math.cos(a) * sp * 0.7
        let vy = -Math.sin(ta) * sp * 0.6 - Math.sin(a) * sp * 0.7
        if (vy > 0 && rnd() < 0.5) vy = -vy
        throwSpark(px, py, vx, vy, 1)
      }
      const ring: number[] = []
      for (let s = 0; s <= 160; s++)
        ring.push(CX + Math.cos((s / 160) * 6.2832) * R, CY + Math.sin((s / 160) * 6.2832) * R)
      strokeRing(ring, 1.3)
      stamp(lx, CX, gy(CX) - GB + 20, 1500, 220, 0.35)
      groundDirty = true
      smearX = CX + R
    }
    if (flash > 0 && smearX < LW + 40) {
      const x = smearX + 2600 * dt
      smear(smearX, x, 0.8)
      smearX = x
      head = x < LW ? [x, CY] : null
    }
    if (t > T_BURST + 0.6 && smearX >= LW + 40) head = null
  }

  function stepSparks(dt: number, paint: boolean): void {
    const kd = Math.exp(-DRAG * dt)
    for (let i = 0; i < N; i++) {
      const ox = Sx[i]
      const oy = Sy[i]
      let vx = Svx[i] * kd
      let vy = Svy[i] * kd + G * dt
      const x = ox + vx * dt
      let y = oy + vy * dt
      let heat = Sheat[i] - Sdec[i] * dt
      const floor = gy(x) + Szo[i]
      if (Ssk[i]) {
        vy = 0
        y = floor
        vx *= Math.exp(-3.2 * dt)
        heat -= 1.6 * dt
        if (rnd() < 0.08) {
          stamp(lx, x, y - GB, 26, 9, 0.18 * heat)
          groundDirty = true
        }
      } else if (y > floor) {
        const imp = vy
        y = floor
        stamp(lx, x, y - GB, 46, 14, 0.4 * heat)
        groundDirty = true
        if (Sgen[i] !== 1 && imp > 160) {
          // a splash: the spark breaks into a small starburst
          const k = 2 + ((rnd() * 5) | 0)
          for (let j = 0; j < k; j++) {
            const a = -Math.PI * (rnd() < 0.5 ? 0.04 + 0.3 * rnd() : 0.66 + 0.3 * rnd())
            const sp = 80 + rnd() * 280
            spark(
              x,
              y - 0.5,
              Math.cos(a) * sp + vx * 0.25,
              Math.sin(a) * sp,
              heat * 0.9,
              2.2 + rnd() * 2.5,
              1
            )
          }
        }
        vy = -imp * 0.16
        vx = vx * 0.55 + (rnd() - 0.5) * 360 // kicked sideways: skitter, not a vertical bounce
        heat *= 0.85
        Sbn[i]++
        if (Sbn[i] > 2 || Math.abs(vy) < 50) Ssk[i] = 1 // then it skitters along the rock
      }
      // A spark passes behind the words: the shader caps its light there, nothing ends at them.
      if (heat <= 0.02 || x < -60 || x > LW + 60) {
        // gone: swap-remove
        N--
        for (const a of f32) a[i] = a[N]
        for (const a of u8) a[i] = a[N]
        i--
        continue
      }
      Sx[i] = x
      Sy[i] = y
      Svx[i] = vx
      Svy[i] = vy
      Sheat[i] = heat
      Sage[i] += dt
      const age = Sage[i]
      if (!paint) continue
      // a long exposure records light per length of path: slow (the apex) is bright, fast is faint
      const spd = Math.hypot(vx, vy)
      const gen = Sgen[i]
      const b =
        Math.pow(heat, 0.9) *
        clamp(380 / (spd + 120), 0.28, 1.5) *
        (gen === 1 ? 0.8 : gen === 2 ? 1.9 : 1) *
        (gen === 1 ? 1 : Math.min(1, 0.25 + age * 6)) // thin where every spark starts, or the ring drowns
      if (b < 0.03) continue
      // colour cools to orange quickly; white only at the source
      const hb = Math.min(NH - 1, (Math.pow(heat, gen === 2 ? 1.1 : 1.8) * NH) | 0)
      const ab = Math.min(NA - 1, (b * NA) | 0)
      bucket[hb * NA + ab].push(ox, oy, x, y)
    }
    if (!paint) return
    ax.globalCompositeOperation = 'lighter'
    ax.lineCap = 'round'
    ax.lineWidth = 0.85
    for (let k = 0; k < bucket.length; k++) {
      const seg = bucket[k]
      if (!seg.length) continue
      ax.strokeStyle = HEAT[(k / NA) | 0]
      ax.globalAlpha = (((k % NA) + 0.6) / NA) * 0.5
      ax.beginPath()
      for (let j = 0; j < seg.length; j += 4) {
        ax.moveTo(seg[j], seg[j + 1])
        ax.lineTo(seg[j + 2], seg[j + 3])
      }
      ax.stroke()
      seg.length = 0
      bloomDirty = true
    }
    ax.globalAlpha = 1
  }

  // the hold: embers dropping off the orb, drawn live so the hold stays calm
  function stepEmbers(dt: number): void {
    if (t > T_BURST + 1.2) {
      emberClock -= dt
      if (emberClock <= 0) {
        emberClock = 0.12 + rnd() * 0.3
        const a = Math.PI * (1.1 + rnd() * 0.8)
        const r = R * (0.5 + rnd() * 0.5)
        embers.push({
          x: CX + Math.cos(a) * r,
          y: CY - Math.sin(a) * r,
          vx: (rnd() - 0.5) * 50,
          vy: 10 + rnd() * 40,
          heat: 1,
          trail: [],
          land: 0
        })
      }
    }
    for (let i = embers.length - 1; i >= 0; i--) {
      const e = embers[i]
      e.trail.push(e.x, e.y)
      if (e.trail.length > 16) e.trail.splice(0, 2)
      if (!e.land) {
        e.vy += 260 * dt
        e.vx *= Math.exp(-1.5 * dt)
        e.vy *= Math.exp(-1.5 * dt)
        e.x += e.vx * dt
        e.y += e.vy * dt
        const f = gy(e.x) + 10
        if (e.y > f) {
          e.y = f
          e.land = 1
          e.vx = (rnd() - 0.5) * 120
          stamp(lx, e.x, e.y - GB, 60, 16, 0.12)
          groundDirty = true
        }
      } else {
        e.x += e.vx * dt
        e.vx *= Math.exp(-4 * dt)
        e.heat -= 1.1 * dt
      }
      e.heat -= 0.12 * dt
      if (e.heat <= 0) embers.splice(i, 1)
    }
  }

  function step(dt: number, paint: boolean): void {
    t += dt
    stepBurn(dt)
    stepSparks(dt, paint)
    stepEmbers(dt)
  }

  function draw(): void {
    const px = view.width
    const py = view.height
    if (groundDirty) {
      gx.globalCompositeOperation = 'source-over'
      gx.fillStyle = '#000'
      gx.fillRect(0, 0, gcomp.width, gcomp.height)
      gx.drawImage(glight, 0, 0, gcomp.width, gcomp.height)
      gx.globalCompositeOperation = 'multiply'
      gx.drawImage(rock, 0, 0)
      groundDirty = false
    }
    if (bloomDirty) {
      bx.clearRect(0, 0, bloom.width, bloom.height)
      bx.filter = 'blur(3px)'
      bx.drawImage(acc, 0, 0, bloom.width, bloom.height)
      bx.filter = 'none'
      bloomDirty = false
    }
    const c = vx2
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.globalCompositeOperation = 'source-over'
    c.fillStyle = css(NIGHT)
    c.fillRect(0, 0, px, py)
    c.globalCompositeOperation = 'lighter'
    c.drawImage(gcomp, 0, GB * S * DPR)
    c.globalAlpha = 0.55
    c.drawImage(bloom, 0, 0, px, py)
    c.globalAlpha = 1
    c.drawImage(acc, 0, 0)
    c.setTransform(DPR * S, 0, 0, DPR * S, 0, 0)
    // the hot heads of sparks still in flight
    c.fillStyle = CORE_CSS
    c.beginPath()
    for (let i = 0; i < N; i++) {
      if (Sheat[i] > 0.55 && !Ssk[i]) c.rect(Sx[i] - 0.7, Sy[i] - 0.7, 1.4, 1.4)
    }
    c.fill()
    if (head) {
      stamp(c, head[0], head[1], 120, 120, 0.9)
      stamp(c, head[0], head[1], 34, 34, 1)
    }
    if (flash > 0) {
      const k = Math.max(0, 1 - (t - T_BURST) / 0.9)
      if (k > 0) stamp(c, CX, CY, 700 * (1.2 - k * 0.4), 700 * (1.2 - k * 0.4), 0.3 * k * k)
    }
    // hold: the orb breathes, embers drop
    if (t > T_BURST) {
      const b = Math.min(1, (t - T_BURST) / 2) * (0.1 + 0.04 * Math.sin(t * 1.3))
      stamp(c, CX, CY, R * 3.2, R * 3.2, b)
    }
    c.lineCap = 'round'
    for (const e of embers) {
      c.strokeStyle = HEAT[Math.min(NH - 1, (e.heat * NH) | 0)]
      c.globalAlpha = 0.85 * e.heat
      c.lineWidth = 1.1
      c.beginPath()
      for (let k = 0; k < e.trail.length; k += 2) {
        if (k) c.lineTo(e.trail[k], e.trail[k + 1])
        else c.moveTo(e.trail[k], e.trail[k + 1])
      }
      c.lineTo(e.x, e.y)
      c.stroke()
      c.globalAlpha = 1
      stamp(c, e.x, e.y, 16, 16, e.heat)
    }
    c.globalAlpha = 1
    c.globalCompositeOperation = 'source-over'
    present()
  }

  /**
   * The exposure to the screen, with the caps placed against the words as they
   * stand now. Every path that shows a frame goes through here, including the
   * one that blits a cached still: that one used to render the quad on its own
   * and so showed whatever rects the last live frame had left in the uniform -
   * on a first reduced-motion visit, none at all, which is the whole of the
   * capping switched off on exactly the frame nobody can look away from.
   */
  function present(): void {
    placeRects(renderer, W, H, lineRects(), rects)
    // The renderer's own ratio, not the canvas's: the rects and gl_FragCoord
    // are both in the render target's pixels, which MAX_PX_PER_UNIT does not touch.
    material.uniforms.uPR.value = renderer.getPixelRatio()
    texture.needsUpdate = true
    renderer.render(quad, camera)
  }

  /** Advance the burn to `target` seconds, stepping at a fixed rate, at most MAX_STEPS a frame. */
  function advance(target: number): void {
    let n = 0
    while (simT + DT <= target && n < MAX_STEPS) {
      simT += DT
      n++
      step(DT, true)
    }
  }

  /** Step to `end` at once. Reading a pixel back every 30 steps stops the canvases queueing thousands of draws. */
  function replay(end: number): void {
    let n = 0
    while (simT + DT <= end) {
      simT += DT
      step(DT, true)
      if (++n % 30 === 0) {
        ax.getImageData(0, 0, 1, 1)
        lx.getImageData(0, 0, 1, 1)
      }
    }
  }

  let pending: [number, number] | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  function flush(): void {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    if (pending === null) return
    const [width, height] = pending
    pending = null
    const was = simT
    if (was > T_BURST + 1.5) {
      // the shower and the smear are over: nothing left to replay
      build(width, height, true)
      return
    }
    build(width, height)
    // the same burn again, up to where it was
    replay(was)
  }

  build(context.width, context.height)

  return {
    introMs: 0,
    skipIntro(): void {
      // no intro: the text is up from the first frame
    },
    frame(ms: number): void {
      advance(ms / 1000 - HOLD)
      draw()
    },
    still(): void {
      flush()
      const key = `${view.width}x${view.height}|${HOURS.join(',')}`
      const cached = STILLS.get(key)
      if (cached !== undefined) {
        vx2.setTransform(1, 0, 0, 1, 0, 0)
        vx2.globalCompositeOperation = 'source-over'
        vx2.drawImage(cached, 0, 0)
        present()
        return
      }
      // the finished state: the orb held, embers dropping
      const end = T_BURST + 3.4
      replay(end)
      draw()
      const [copy, cg] = canvas2d(view.width, view.height)
      cg.drawImage(view, 0, 0)
      if (STILLS.size >= STILLS_MAX) STILLS.delete(STILLS.keys().next().value as string)
      STILLS.set(key, copy)
    },
    resize(width: number, height: number): void {
      // The rebuild redraws the rock per pixel and replays the burn, so wait for a drag to settle;
      // until then the last frame stays on screen, stretched by the quad.
      pending = [width, height]
      if (timer !== undefined) clearTimeout(timer)
      timer = setTimeout(flush, 150)
    },
    dispose(): void {
      if (timer !== undefined) clearTimeout(timer)
      texture.dispose()
      material.dispose()
      geometry.dispose()
      for (const c of [view, acc, bloom, rock, glight, gcomp, glow]) c.width = c.height = 0
    }
  }
}
