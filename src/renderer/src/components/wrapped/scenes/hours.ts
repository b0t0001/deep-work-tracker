/**
 * `hours`: the year as a five-armed spiral galaxy drawn in dots alone.
 *
 * Reference look: M101 for the many arms and branching spurs, M51 for the warm
 * bulge, cool arms and pink young stars. A 3D point cloud - a fat bulge and a
 * thick disc - where arms read purely from dot density and depth from size and
 * brightness, with a slow turn and a slight orbit for parallax. Nothing is a
 * smooth patch.
 *
 * One dot per counted session of the year flares once, in date order
 * (`sessionOrder`), and settles on an arm; the galaxy is revealed from the core
 * outward as the year goes.
 *
 * Text margin: over the type's soft oval and the button row a dot is capped at
 * the brightness of the outer disc. Nothing is drawn dark, the light is only
 * capped, so there is no plate behind the words.
 */
import {
  AdditiveBlending,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector4
} from 'three'
import { sessionOrder } from '@shared/wrappedScenes/galaxy'
import type { SceneContext, WrappedScene } from '../scene'

const INTRO = 5.2 // seconds the year takes to pop in
const TILT = 0.88 // tipped toward the viewer, arms still open
const FOV = 30

let seed = 20260101
const rnd = (): number => {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const gauss = (): number => {
  let u = 0
  while (!u) u = rnd()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185 * rnd())
}
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v))

type Rgb = [number, number, number]
/** sRGB numbers: these shaders write straight to the screen. */
const rgb = (hex: string): Rgb =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb
const mix3 = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => v + (b[i] - v) * t) as Rgb

// Arms: ARMS log-spirals, with spurs branching off between them.
const ARMS = 5
const PITCH_DEG = 24
const R0 = 0.06
const TANP = Math.tan((PITCH_DEG * Math.PI) / 180)
const SIN_P = Math.sin((PITCH_DEG * Math.PI) / 180)
/** Each arm's phase wanders a little with radius, so the five are not a pinwheel. */
const wobble = (i: number, r: number): number =>
  0.35 * Math.sin(5.0 * r + i * 2.3) + 0.15 * Math.sin(11.0 * r + i * 1.1)
const armTheta = (i: number, r: number): number =>
  (i * 2 * Math.PI) / ARMS + Math.log(r / R0) / TANP + wobble(i, r)
/** Ribbon half-width in disc units, widening outward. */
const armWidth = (r: number): number => 0.014 + 0.02 * r
/** 1 on a ridge, about 0 in the gaps between arms. */
function armDensity(r: number, th: number): number {
  let best = 0
  for (let i = 0; i < ARMS; i++) {
    const d = Math.atan2(Math.sin(th - armTheta(i, r)), Math.cos(th - armTheta(i, r))) * r * SIN_P
    best = Math.max(best, Math.exp((-d * d) / (2 * armWidth(r) ** 2)))
  }
  // Spurs: a looser, fainter pattern branching off the arms mid-disc.
  const spur =
    Math.pow(
      0.5 + 0.5 * Math.cos(ARMS * (th - Math.log(r / R0) / Math.tan((38 * Math.PI) / 180)) + 1.7),
      18
    ) *
    clamp01((r - 0.3) / 0.15) *
    clamp01((0.95 - r) / 0.2)
  return Math.max(best, 0.35 * spur)
}
/** How far the year has revealed the galaxy: inner first. */
const reveal = (r: number): number => 0.2 + (INTRO - 0.8) * clamp01((r - 0.08) / 0.9)

interface Layer {
  p: number[]
  c: number[]
  s: number[]
  b: number[]
  f: number[]
}
const layer = (): Layer => ({ p: [], c: [], s: [], b: [], f: [] })
function push(
  L: Layer,
  r: number,
  th: number,
  z: number,
  c: Rgb,
  size: number,
  birth: number,
  flash = 0
): void {
  L.p.push(r * Math.cos(th), r * Math.sin(th), z)
  L.c.push(c[0], c[1], c[2])
  L.s.push(size)
  L.b.push(birth)
  L.f.push(flash)
}

const VERT = /* glsl */ `
  attribute vec3 color; attribute float size, birth, flash;
  uniform float uTime, uRot, uScale; uniform vec2 uRes; uniform vec4 uOval;
  varying vec3 vC; varying float vPop;
  void main() {
    float r = length(position.xy), th = atan(position.y, position.x) + uRot;
    vec4 mv = modelViewMatrix * vec4(r * cos(th), r * sin(th), position.z, 1.0);
    float depth = -mv.z, age = uTime - birth;
    float pop = flash * step(0.0, age) * exp(-max(age, 0.0) * 4.0);
    float on = flash > 0.5 ? step(0.0, age) * 0.55 : smoothstep(0.0, 0.8, age);
    float fall = clamp(1.35 - 0.3 * (depth - 1.6), 0.5, 1.25);
    vC = color * on * fall + vec3(1.0, 0.97, 0.9) * pop * 1.4; vPop = pop;
    gl_PointSize = max(1.5, size * uScale / depth * (1.0 + 2.0 * pop));
    gl_Position = projectionMatrix * mv;
    // over the type and the buttons a dot stays as faint as the outer disc
    vec2 sp = (gl_Position.xy / gl_Position.w * 0.5 + 0.5) * uRes; sp.y = uRes.y - sp.y;
    float te = length((sp - uOval.xy) / uOval.zw);
    vec2 e2 = max(vec2(0.019, 0.917) * uRes - sp, sp - vec2(0.984, 0.989) * uRes);
    float over = max(1.0 - smoothstep(0.95, 1.6, te), 1.0 - smoothstep(-6.0, 60.0, max(e2.x, e2.y)));
    vC = mix(vC, min(vC, vec3(0.05)), over);
  }`
const STAR_FRAG = /* glsl */ `
  varying vec3 vC; varying float vPop;
  void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float d = length(p); if (d > 1.0) discard;
    float core = 1.0 - smoothstep(0.35, 0.5, d), halo = exp(-d * d * 5.0) * (0.18 + 0.5 * vPop) * (1.0 - d);
    gl_FragColor = vec4(vC * (core + halo), 1.0); }`
const SKY_VERT = /* glsl */ `
  attribute vec3 color; attribute float size; varying vec3 vC; varying float vS;
  uniform float uTime, uPixelRatio; uniform vec2 uRes;
  void main(){
    vec2 q = position.xy * uRes + vec2(-2.2, 0.7) * uTime * position.z;
    q = mod(q, uRes);
    // kept off the text box and the Close button by composition
    vec2 f = q / uRes;
    float off = (1.0 - step(f.x, 0.48) * step(0.29, f.y) * step(f.y, 0.68)) * (1.0 - step(0.92, f.x) * step(f.y, 0.078));
    vC = color * off * smoothstep(0.0, 1.0, uTime); vS = size * uPixelRatio;
    gl_PointSize = vS; gl_Position = vec4(f.x * 2.0 - 1.0, 1.0 - f.y * 2.0, 0.0, 1.0); }`
const SKY_FRAG = /* glsl */ `
  varying vec3 vC; varying float vS; void main(){ vec2 p = gl_PointCoord * 2.0 - 1.0; float d = dot(p, p); if (d > 1.0) discard;
    float big = step(4.0, vS);
    gl_FragColor = vec4(vC * (exp(-d * mix(5.0, 18.0, big)) + big * 0.12 * exp(-d * 3.0)), 1.0); }`

export default function hours(ctx: SceneContext): WrappedScene {
  const { renderer, palette, textBox } = ctx
  let width = ctx.width
  let height = ctx.height
  const { yellow, cyan, pink, light } = palette.hues
  const white: Rgb = [1, 1, 1]
  // Palette yellow, cyan and pink as starlight: tinted toward white, never another hue.
  const WARM = mix3(rgb(yellow), white, 0.4)
  const COOL = mix3(rgb(cyan), white, 0.55)
  const PINK = mix3(rgb(pink), white, 0.1)
  const BULB = mix3(rgb(light), WARM, 0.35)
  const SESSION_WARM = mix3(WARM, white, 0.35)
  const SESSION_COOL = mix3(COOL, white, 0.5)

  const pixelRatio = renderer.getPixelRatio()
  const U = {
    uTime: { value: 0 },
    uRot: { value: 0 },
    uScale: { value: 0 },
    uRes: { value: new Vector2(width, height) },
    uOval: { value: new Vector4() },
    uPixelRatio: { value: pixelRatio }
  }
  const sizeUniforms = (): void => {
    U.uScale.value = (height * pixelRatio) / (2 * Math.tan((FOV / 2) * (Math.PI / 180)))
    U.uRes.value.set(width, height)
    // A soft oval inside the text box, as the prototype's was inside its type.
    const hw = ((textBox.right - textBox.left) / 2) * width
    const hh = ((textBox.bottom - textBox.top) / 2) * height
    U.uOval.value.set(
      ((textBox.left + textBox.right) / 2) * width,
      ((textBox.top + textBox.bottom) / 2) * height,
      hw * 0.8,
      hh * 0.92
    )
  }
  sizeUniforms()

  // --- the galaxy: every bit of light is a dot ---
  seed = 20260101
  const field = layer()
  const sessions = layer()
  for (let k = 0; k < 24000; k++) {
    // bulge: an ellipsoid of old, warm stars, densest at the centre
    const sc = 0.025 + 0.09 * Math.pow(rnd(), 1.3)
    const x = gauss() * sc
    const y = gauss() * sc
    const z = gauss() * sc * 0.65
    const r = Math.hypot(x, y)
    const b = (0.36 + 0.3 * rnd()) * (1 + 0.8 * Math.exp(-r / 0.035))
    push(
      field,
      r,
      Math.atan2(y, x),
      z,
      mix3(BULB, WARM, Math.min(1, r * 6)).map((v) => v * b) as Rgb,
      0.0034 + 0.0016 * rnd(),
      reveal(r) * 0.6 + 0.4 * rnd()
    )
  }
  const DISC_DOTS = 100000
  const INTERARM = 0.035 // share of dots kept between arms: lower = darker gaps
  let placed = 0
  while (placed < DISC_DOTS) {
    const r = 0.08 - Math.log(1 - rnd() * 0.985) * 0.36
    const th = rnd() * 6.2832
    if (r > 1.25) continue
    const arm = armDensity(r, th)
    const clump = 0.55 + 0.45 * Math.sin(r * 31 + th * 3 + 1.3 * Math.sin(th * 5)) // star clouds along each arm
    const inner = 0.08 + 0.92 * clamp01((r - 0.12) / 0.2) // the bulge, not the arms, owns the centre
    if (rnd() > (INTERARM + (1 - INTERARM) * arm * clump) * inner) continue
    placed++
    const z = gauss() * (0.008 + 0.012 * r)
    const near = arm > 0.5 && rnd() < 0.012 // young pink stars on the arm crests
    const c = near ? PINK : mix3(WARM, COOL, clamp01((r - 0.1) / 0.25))
    const b =
      (0.35 + 0.45 * rnd()) * (0.55 + 0.45 * arm) * Math.min(1, Math.max(0.1, (0.98 - r) / 0.5))
    push(
      field,
      r,
      th,
      z,
      c.map((v) => v * b) as Rgb,
      0.0038 + 0.0025 * rnd() + (near ? 0.002 : 0),
      reveal(r) + 0.3 * rnd()
    )
  }
  // One dot per counted session, flaring at its place in the year's order.
  for (const f of sessionOrder(ctx.rows)) {
    const birth = 0.3 + (INTRO - 0.8) * f
    // land inside what has been revealed by then, mostly on the arms
    const rMax = 0.1 + 0.5 * clamp01((birth - 0.2) / (INTRO - 0.8)) + 0.04
    const r = 0.09 + (rMax - 0.09) * Math.sqrt(rnd())
    const th =
      rnd() < 0.8
        ? armTheta(Math.floor(rnd() * ARMS), r) + (gauss() * armWidth(r)) / (r * SIN_P)
        : rnd() * 6.2832
    push(
      sessions,
      r,
      th,
      gauss() * 0.02,
      r < 0.18 ? SESSION_WARM : SESSION_COOL,
      0.007 + 0.003 * rnd(),
      birth,
      1
    )
  }

  const disposables: { dispose(): void }[] = []
  const scene = new Scene()
  const camera = new PerspectiveCamera(FOV, width / height, 0.1, 50)
  camera.position.set(0, 0, 2.35)
  // the bright arms stay right of the text; the faint outer disc runs behind it
  const view = (): void => {
    camera.aspect = width / height
    camera.setViewOffset(width, height, -0.225 * width, 0.022 * height, width, height)
  }
  view()
  const roll = new Group()
  const tilt = new Group()
  roll.add(tilt)
  scene.add(roll)
  for (const L of [field, sessions]) {
    const g = new BufferGeometry()
    for (const [k, v, n] of [
      ['position', L.p, 3],
      ['color', L.c, 3],
      ['size', L.s, 1],
      ['birth', L.b, 1],
      ['flash', L.f, 1]
    ] as const) {
      g.setAttribute(k, new Float32BufferAttribute(v, n))
    }
    const m = new ShaderMaterial({
      uniforms: U,
      vertexShader: VERT,
      fragmentShader: STAR_FRAG,
      blending: AdditiveBlending,
      transparent: true,
      depthTest: false,
      depthWrite: false
    })
    const o = new Points(g, m)
    o.frustumCulled = false
    tilt.add(o)
    disposables.push(g, m)
  }

  // --- the sky: a real star field, mostly tiny, drifting very slowly with parallax ---
  const sky = new Scene()
  {
    const p: number[] = []
    const c: number[] = []
    const s: number[] = []
    const tints: Rgb[] = [
      [1, 1, 1],
      mix3(rgb(cyan), white, 0.8),
      mix3(rgb(yellow), white, 0.7),
      mix3(rgb(yellow), white, 0.85)
    ]
    for (let k = 0; k < 1400; k++) {
      const m = Math.pow(rnd(), 6) // nearly all faint, a handful bright
      const tint = tints[Math.floor(rnd() * 4)]
      p.push(rnd(), rnd(), 0.3 + 0.7 * rnd()) // z = depth: nearer stars drift further
      c.push(...tint.map((v) => v * (0.22 + 0.7 * m)))
      s.push(1.3 + 3.6 * m)
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(p, 3))
    g.setAttribute('color', new Float32BufferAttribute(c, 3))
    g.setAttribute('size', new Float32BufferAttribute(s, 1))
    const m = new ShaderMaterial({
      uniforms: U,
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      blending: AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      transparent: true
    })
    const o = new Points(g, m)
    o.frustumCulled = false
    sky.add(o)
    disposables.push(g, m)
  }

  /** Turn: a gentle settle into one revolution every couple of minutes; trailing arms. */
  const rot = (t: number): number => -(0.05 * t + 0.28 * (1 - Math.exp(-t / 1.4)))
  function draw(t: number): void {
    U.uTime.value = t
    U.uRot.value = rot(t)
    // a slow orbit: near and far dots slide past each other
    tilt.rotation.x = -TILT + 0.06 * Math.sin(t * 0.09)
    roll.rotation.z = -0.42 + 0.05 * Math.sin(t * 0.06 + 1)
    renderer.autoClear = false
    renderer.render(sky, camera)
    renderer.render(scene, camera)
    renderer.autoClear = true
  }

  let offset = 0 // ms added after skipIntro, so the clock jumps once
  let last = 0
  return {
    introMs: INTRO * 1000,
    frame(t: number): void {
      last = t
      draw((t + offset) / 1000)
    },
    still(): void {
      draw(INTRO + 2)
    },
    skipIntro(): void {
      offset = Math.max(offset, (INTRO + 1) * 1000 - last)
    },
    resize(w: number, h: number): void {
      width = w
      height = h
      sizeUniforms()
      view()
      camera.updateProjectionMatrix()
    },
    dispose(): void {
      for (const d of disposables) d.dispose()
    }
  }
}
