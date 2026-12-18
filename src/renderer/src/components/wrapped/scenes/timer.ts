/**
 * `timer`: a LiDAR hourglass that drains, holds, flips and drains again forever.
 *
 * Ported from the approved prototype (`notes/wrapped-frames/proto/12-timer.html`).
 * It has no data input: the headline names the timer, and the sand always runs
 * out completely (a part-drained glass read as a mistake). Small solid dots with
 * a little light, coloured by height - cobalt below, pink, then orange - on night,
 * with scan rings on the floor, as an Ouster scan of a street renders.
 *
 * The sand lives in two places per grain, `position` (its seat in the full top
 * bulb) and `aBot` (its seat in the cone below), both packed against the glass's
 * own curve, and `uDir` mirrors both through the neck once the glass is upside
 * down. That mirroring, and the settle that slides the cone through the bulb
 * as the glass is set down, is what keeps sand conforming to the glass after a flip.
 *
 * Gravity never pauses. Through a flip the piles are turned against the glass's
 * own turn (`uCounter`, `uLand`) so they stay on the world's floor of their bulbs,
 * and the pour starts the moment the full bulb rises past level - halfway through
 * the turn - with the stream falling along world-down (`uDown`, in the glass's
 * frame) into the lower bulb while the glass is still turning.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CustomBlending,
  Group,
  Matrix3,
  Matrix4,
  OneFactor,
  OneMinusSrcColorFactor,
  PerspectiveCamera,
  Points,
  Quaternion,
  Scene,
  ShaderMaterial,
  Vector3
} from 'three'
import { openX } from '../sceneKitA'
import { TEXT_MASK_GLSL } from '../textMask'
import type { SceneContext, WrappedScene } from '../scene'

const TIMER_MIN = 60
const GRAINS_PER_MIN = 150
const N = TIMER_MIN * GRAINS_PER_MIN

/** Half the glass's height. */
const H = 1.7
/** The first sweep that reveals the glass. */
const SCAN_IN_MS = 1400
const POUR_START = 900
/** All 60 minutes, poured in the intro. */
const POUR_MS = 6600
const FALL_MS = 650
const INTRO_END = POUR_START + POUR_MS + FALL_MS
// After the intro: hold, then flip the glass end over end and pour again, forever.
const HOLD_MS = 4000
const FLIP_MS = 1400
/** The pour begins once the full bulb is above the neck: halfway through the turn. */
const POUR_LEAD = FLIP_MS / 2
// Starting the pour 1 s earlier lengthens it by the same 1 s, so the cycle is unchanged.
const CYCLE_POUR_MS = 5200
const CYCLE_MS = HOLD_MS + POUR_LEAD + CYCLE_POUR_MS + FALL_MS
const DEPTH = 18
/** A moment with the first drain done and the camera in its resting push-in. */
const STILL_AT = 9000

/** The glass's radius at height y: two bulbs meeting at a narrow neck. */
function glassR(y: number): number {
  const s = Math.min(Math.abs(y) / H, 1)
  return 0.07 + 0.95 * Math.pow(Math.sin(Math.PI * Math.min(s, 0.94)), 0.75)
}

function rng(seed: number): () => number {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647), (s - 1) / 2147483646)
}

const lin = (hex: string): Vector3 => {
  const c = new Color(hex)
  return new Vector3(c.r, c.g, c.b)
}

const ease = (x: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3)
const inOut = (x: number): number => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)

const FOG = /* glsl */ `
uniform vec2 uFog;
uniform float uTime;
uniform float uScale;
float fade(float depth) { return 1.0 - smoothstep(uFog.x, uFog.y, depth); }
// The scan line climbs the glass every 11 s; the first pass reveals it.
float band(float y) {
  float s = uTime < ${SCAN_IN_MS.toFixed(1)} ? uTime / ${SCAN_IN_MS.toFixed(1)} : fract((uTime - ${SCAN_IN_MS.toFixed(1)}) / 11000.0);
  return exp(-pow((y - mix(-2.0, 2.2, s)) * 6.0, 2.0));
}
float revealed(float y) {
  return smoothstep(0.0, 0.08, mix(-2.0, 2.2, clamp(uTime / ${SCAN_IN_MS.toFixed(1)}, 0.0, 1.0)) - y);
}
`

// Solid to a third, a sharp edge, a little light: the Constellation's LiDAR dot.
const FRAG = /* glsl */ `
${TEXT_MASK_GLSL}
varying vec3 vColor;
varying float vFade;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float core = 1.0 - smoothstep(0.3, 0.38, r);
  float glow = exp(-r * r * 5.0) * 0.32 * (1.0 - r);
  float a = clamp(core + glow * (1.0 - core), 0.0, 1.0) * vFade;
  // A hotter centre that scales with the dot, so a faint far dot stays faint.
  vec3 c = vColor * (1.0 + 0.6 * (1.0 - smoothstep(0.0, 0.3, r)));
  // Premultiplied: scaling both fades the dot to the night behind it under the text.
  gl_FragColor = vec4(c * a, a) * (1.0 - textMask());
  // The host draws this target to the screen as it is, so encode here, as the prototype's canvas did.
  gl_FragColor = sRGBTransferOETF(gl_FragColor);
}
`

const SCAN_VERT = /* glsl */ `
attribute vec3 color;
attribute float size;
uniform float uRamp;
uniform vec3 uLo;
uniform vec3 uMid;
uniform vec3 uHi;
varying vec3 vColor;
varying float vFade;
${FOG}
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float depth = max(0.1, -mv.z);
  float wy = (modelMatrix * vec4(position, 1.0)).y;
  // The glass is coloured by its height in the world, as a scanner sees it, so the
  // ramp stays cobalt below and orange above however the glass is turned.
  float u = clamp((wy + ${H.toFixed(2)}) / ${(2 * H).toFixed(2)}, 0.0, 1.0) * 2.0;
  vec3 ramp = u < 1.0 ? mix(uLo, uMid, u) : mix(uMid, uHi, u - 1.0);
  vec3 base = uRamp > 0.5 ? ramp * color.x : color;
  // The floor is left out of the sweep: its far rings run behind the text.
  float b = band(wy) * uRamp;
  vColor = base * (0.8 + 1.1 * b) + vec3(0.25) * b;
  vFade = fade(depth) * revealed(wy);
  gl_PointSize = clamp(size * uScale / depth, 1.5, 18.0);
  gl_Position = projectionMatrix * mv;
}
`

const SAND_VERT = /* glsl */ `
attribute vec3 aBot;
attribute float aLeave;
attribute float aTone;
uniform vec3 uDeep;
uniform vec3 uGold;
uniform float uPour;
uniform float uPourMs;
uniform float uDir;
uniform float uSettle;
uniform mat3 uCounter;
uniform mat3 uLand;
uniform vec3 uDown;
varying vec3 vColor;
varying float vFade;
${FOG}
// glassR, as on the CPU: two bulbs meeting at a narrow neck.
float glassR(float y) {
  float s = min(abs(y) / ${H.toFixed(3)}, 1.0);
  return 0.07 + 0.95 * pow(sin(3.14159265 * min(s, 0.94)), 0.75);
}
// A pile turned by R about the centre of the bulb on that side, kept inside the glass.
vec3 turned(mat3 R, vec3 v, float side) {
  vec3 C = vec3(0.0, side * ${(H * 0.55).toFixed(3)}, 0.0);
  vec3 q = C + R * (v - C);
  float rr = max(0.0, glassR(q.y) - 0.04);
  float l = length(q.xz);
  if (l > rr) q.xz *= rr / l;
  q.y = side * clamp(q.y * side, 0.08, ${(H * 0.97).toFixed(3)});
  return q;
}
void main() {
  // position: the grain's place in a full top bulb, packed up from the neck so it
  // fills the glass's curve with a level surface. aBot: its place in the cone on the
  // bottom bulb's curved floor. uDir mirrors both through the neck once the glass has
  // been turned over (object space is upside down then), so every pour runs the same
  // way down the world.
  vec3 m = vec3(1.0, uDir, 1.0);
  vec3 S = position * m;
  vec3 D = aBot * m;
  float t = uPour - aLeave * uPourMs;
  vec3 src = S;
  float hot = 0.0;
  if (uSettle < 1.0) {
    // Mid-flip the sand keeps falling: the pile is turned against the glass's own turn
    // about its bulb's centre, so it stays on the world's floor of the bulb - against
    // the wall as the glass passes level, at the neck end as it comes upright - then
    // packs level, grain by grain, as the glass is set down.
    vec3 D0 = aBot * vec3(1.0, -uDir, 1.0);
    vec3 q = turned(uCounter, D0, sign(D0.y));
    float k = clamp((uSettle - 0.5 - 0.3 * aTone) / 0.2, 0.0, 1.0);
    src = mix(q, S, k * k * (3.0 - 2.0 * k));
  }
  vec3 p = src;
  if (t > 0.0) {
    // The landing seat, held on the world's floor of the lower bulb while the glass turns.
    vec3 L = uSettle < 1.0 ? turned(uLand, D, sign(D.y)) : D;
    float ph = t / ${FALL_MS.toFixed(1)};
    vec3 neck = vec3(0.0, 0.02 * uDir, 0.0);
    if (ph < 0.2) {
      p = mix(src, neck, ph / 0.2);
      hot = ph / 0.2;
    } else if (ph < 1.0) {
      float f = (ph - 0.2) / 0.8;
      // Straight down the world, a thin stream that spreads only as it lands.
      vec3 v = L - neck;
      float along = dot(v, uDown);
      vec3 w = vec3(1.0, 0.0, -1.0) * 0.012 * (aTone - 0.5);
      p = neck + uDown * along * f * f + (v - along * uDown) * smoothstep(0.7, 1.0, f) + w;
      hot = 1.0 - smoothstep(0.75, 1.0, f);
    } else {
      p = L;
    }
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = max(0.1, -mv.z);
  float b = band((modelMatrix * vec4(p, 1.0)).y);
  vec3 c = mix(uDeep, uGold, aTone);
  vColor = mix(c, vec3(1.0, 0.93, 0.8), hot * 0.7) * (1.0 + 0.9 * b);
  vFade = fade(depth) * revealed((modelMatrix * vec4(S, 1.0)).y);
  gl_PointSize = clamp(0.04 * uScale / depth, 2.0, 20.0);
  gl_Position = projectionMatrix * mv;
}
`

export default function timer(ctx: SceneContext): WrappedScene {
  const { renderer, palette } = ctx
  const P = palette.hues
  const rand = rng(7)
  let width = ctx.width
  let height = ctx.height
  const ratio = renderer.getPixelRatio()

  /** Candidate grain positions packed inside one bulb (sign: +1 top, -1 bottom). */
  const bulb = (sign: number, step: number): Vector3[] => {
    const out: Vector3[] = []
    for (let y = 0.06; y < H * 0.9; y += step) {
      const R = glassR(y) - 0.05
      for (let r = 0; r <= R; r += step) {
        const n = Math.max(1, Math.round((2 * Math.PI * r) / step))
        const off = rand() * Math.PI * 2
        for (let k = 0; k < n; k++) {
          const a = off + ((k + (rand() - 0.5) * 0.5) / n) * Math.PI * 2
          const rr = Math.min(R, r + (rand() - 0.5) * step * 0.5)
          out.push(
            new Vector3(Math.cos(a) * rr, sign * y + (rand() - 0.5) * step * 0.5, Math.sin(a) * rr)
          )
        }
      }
    }
    return out
  }

  const scene = new Scene()
  const camera = new PerspectiveCamera(38, width / height, 0.1, 400)
  // The hero sits right, clear of the text, as in the prototype.
  const aimAt = (): number => Math.min(0.665, openX(ctx.textBox))
  let aimX = aimAt()
  const AIM_Y = 0.5
  const applyView = (): void => {
    camera.aspect = width / height
    camera.setViewOffset(width, height, (0.5 - aimX) * width, (0.5 - AIM_Y) * height, width, height)
    uniforms.uScale.value = (ratio * height) / (2 * Math.tan((19 * Math.PI) / 180))
  }
  const uniforms = {
    uFog: { value: [0.38 * DEPTH, DEPTH] },
    uTime: { value: 0 },
    uScale: { value: 1 },
    ...ctx.textMask
  }
  applyView()
  const blend = {
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcColorFactor
  }

  // ---- the scan: glass, frame and floor, coloured by height like the reference
  let pos: number[] = []
  let col: number[] = []
  let size: number[] = []
  const push = (x: number, y: number, z: number, c: Vector3, s: number): void => {
    pos.push(x, y, z)
    col.push(c.x, c.y, c.z)
    size.push(s)
  }
  const cloud = (): BufferGeometry => {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
    g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3))
    g.setAttribute('size', new BufferAttribute(new Float32Array(size), 1))
    return g
  }
  for (let y = -H * 0.94; y <= H * 0.94; y += 0.035) {
    const r = glassR(y)
    const m = Math.max(8, Math.round((2 * Math.PI * r) / 0.032))
    const off = rand()
    const c = new Vector3(1.2, 0, 0)
    for (let k = 0; k < m; k++) {
      const a = ((k + off) / m) * Math.PI * 2
      push(Math.cos(a) * r, y, Math.sin(a) * r, c, 0.017)
    }
  }
  // Plates top and bottom, and three posts.
  for (const py of [H * 0.97, -H * 0.97]) {
    const c = new Vector3(1, 0, 0)
    for (let r = 0.1; r <= 1.32; r += 0.053) {
      const m = Math.round((2 * Math.PI * r) / 0.035)
      for (let k = 0; k < m; k++) {
        const a = (k / m) * Math.PI * 2
        push(Math.cos(a) * r, py, Math.sin(a) * r, c, 0.02)
      }
    }
  }
  for (let p = 0; p < 3; p++) {
    const a = (p / 3) * Math.PI * 2 + 0.5
    for (let y = -H * 0.97; y <= H * 0.97; y += 0.015) {
      push(Math.cos(a) * 1.22, y, Math.sin(a) * 1.22, new Vector3(1, 0, 0), 0.026)
    }
  }
  const glassGeo = cloud()
  pos = []
  col = []
  size = []
  // The floor the scanner sees: rings, as a spinning sensor lays them, dimming outwards.
  const floorC = lin(P.cobalt).lerp(lin(P.cyan), 0.35)
  for (let r = 1.55; r < 9; r += 0.14) {
    const m = Math.round((2 * Math.PI * r) / 0.05)
    const c = floorC
      .clone()
      .multiplyScalar(
        r < 2.4 ? 1.0 - 0.4 * (r - 1.55) : Math.max(0.05, 0.66 * Math.exp(-(r - 2.4) * 0.8))
      )
    for (let k = 0; k < m; k++) {
      const a = (k / m) * Math.PI * 2 + rand() * 0.01
      push(Math.cos(a) * r, -H * 1.02, Math.sin(a) * r, c, 0.017)
    }
  }
  const floorGeo = cloud()
  const ramp = [lin(P.cobalt), lin(P.pink), lin(P.orange)]
  const scanMat = (r: number): ShaderMaterial =>
    new ShaderMaterial({
      vertexShader: SCAN_VERT,
      fragmentShader: FRAG,
      ...blend,
      uniforms: {
        ...uniforms,
        uRamp: { value: r },
        uLo: { value: ramp[0] },
        uMid: { value: ramp[1] },
        uHi: { value: ramp[2] }
      }
    })
  // The glass, frame and sand turn together; the floor stays put.
  const hourglass = new Group()
  scene.add(hourglass)
  const glassMat = scanMat(1)
  const floorMat = scanMat(0)
  const glassPts = new Points(glassGeo, glassMat)
  const floorPts = new Points(floorGeo, floorMat)
  glassPts.frustumCulled = floorPts.frustumCulled = false
  hourglass.add(glassPts)
  scene.add(floorPts)

  // ---- the sand: 60 minutes in the top bulb; all of them drain from the surface
  // centre (a funnel) and build a cone below.
  // The packing step that gives enough seats (found by stepping 0.08 down by 0.002; ten
  // passes fell short). Burning the random numbers those passes drew keeps the grains
  // exactly where the search put them, without ten allocation passes at build time.
  const step = 0.059999999999999984
  for (let i = 0; i < 245127; i++) rand()
  let top = bulb(1, step)
  top = top
    .sort((a, b) => a.y - b.y)
    .slice(0, N)
    .sort((a, b) => b.y - 0.7 * Math.hypot(b.x, b.z) - (a.y - 0.7 * Math.hypot(a.x, a.z)))
  const bottom = bulb(-1, step)
    .sort((a, b) => a.y + H + 0.9 * Math.hypot(a.x, a.z) - (b.y + H + 0.9 * Math.hypot(b.x, b.z)))
    .slice(0, N)
  const tp = new Float32Array(N * 3)
  const bp = new Float32Array(N * 3)
  const leave = new Float32Array(N)
  const tone = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    top[i].toArray(tp, i * 3)
    if (i < bottom.length) bottom[i].toArray(bp, i * 3)
    leave[i] = i / N
    tone[i] = Math.pow(rand(), 1.3)
  }
  const sandGeo = new BufferGeometry()
  sandGeo.setAttribute('position', new BufferAttribute(tp, 3))
  sandGeo.setAttribute('aBot', new BufferAttribute(bp, 3))
  sandGeo.setAttribute('aLeave', new BufferAttribute(leave, 1))
  sandGeo.setAttribute('aTone', new BufferAttribute(tone, 1))
  const pour = {
    uPour: { value: 0 },
    uPourMs: { value: POUR_MS },
    uDir: { value: 1 },
    uSettle: { value: 1 },
    uCounter: { value: new Matrix3() },
    uLand: { value: new Matrix3() },
    uDown: { value: new Vector3(0, -1, 0) }
  }
  const sandMat = new ShaderMaterial({
    vertexShader: SAND_VERT,
    fragmentShader: FRAG,
    uniforms: {
      ...uniforms,
      ...pour,
      uDeep: { value: lin(P.orange) },
      uGold: { value: lin(P.yellow) }
    },
    ...blend
  })
  const sand = new Points(sandGeo, sandMat)
  sand.frustumCulled = false
  hourglass.add(sand)

  // ---- camera: a slow push-in through the intro, then the house drift
  const target = new Vector3(0, -0.05, 0)
  const azAt = (t: number): number =>
    0.15 + 0.25 * ease(t / 7500) + 0.035 * Math.max(0, t / 1000 - 7.5)
  const flipProgress = (t: number): number => {
    const u = t - INTRO_END - HOLD_MS
    if (u < 0) return -1
    const local = u % CYCLE_MS
    return local < FLIP_MS ? local / FLIP_MS : -1
  }
  const pose = (t: number): void => {
    const s = t / 1000
    const intro = ease(t / 7500)
    // The camera eases back while the glass turns: across its diagonal it is a third
    // taller than standing, and would run into the text and the progress bars.
    const fp = flipProgress(t)
    const dist = 7.8 - 1.75 * intro + (fp >= 0 ? 1.4 * Math.sin(Math.PI * fp) : 0)
    const az = azAt(t)
    const h = 2.2 - 0.5 * intro + 0.03 * Math.sin(s * 0.6)
    camera.position.set(Math.sin(az) * dist, h, Math.cos(az) * dist)
    camera.lookAt(target)
  }

  const axis = new Vector3()
  const stepQ = new Quaternion()
  // Each flip turns about the line of sight at its start, so it reads as a wheel
  // turning in the picture rather than tipping toward the camera.
  const flipAxis = (j: number): Vector3 => {
    const a = azAt(INTRO_END + HOLD_MS + (j - 1) * CYCLE_MS)
    return axis.set(Math.sin(a), 0, Math.cos(a))
  }
  // The turns already finished, accumulated once: flip j is folded in the first
  // time the clock passes it, so a frame costs one rotation however long it runs.
  const done = new Quaternion()
  let doneCount = 0
  const flipQ = new Quaternion()
  const counterQ = new Quaternion()
  const doneInv = new Quaternion()
  const counterM = new Matrix4()
  const timeline = (t: number): void => {
    hourglass.position.set(0, 0, 0)
    const u = t - INTRO_END - HOLD_MS
    pour.uSettle.value = 1
    if (u < 0) {
      flipQ.identity()
      pour.uPour.value = t - POUR_START
      pour.uPourMs.value = POUR_MS
      pour.uDir.value = 1
      pour.uDown.value.set(0, -1, 0)
    } else {
      const k = Math.floor(u / CYCLE_MS) + 1
      const local = u - (k - 1) * CYCLE_MS
      if (k - 1 < doneCount) {
        done.identity()
        doneCount = 0
      }
      while (doneCount < k - 1) {
        doneCount++
        done.premultiply(stepQ.setFromAxisAngle(flipAxis(doneCount), -Math.PI))
      }
      flipQ.copy(done)
      const dir = k % 2 ? -1 : 1
      pour.uDir.value = dir
      pour.uDown.value.set(0, -dir, 0)
      if (local < FLIP_MS) {
        const p = local / FLIP_MS
        // The sand follows the turn from its first degree: its pile is turned back by
        // the glass's own turn, expressed in the glass's frame, so it stays down.
        pour.uSettle.value = p
        doneInv.copy(done).invert()
        counterQ.setFromAxisAngle(flipAxis(k), Math.PI * inOut(p))
        counterQ.premultiply(doneInv).multiply(done)
        pour.uCounter.value.setFromMatrix4(counterM.makeRotationFromQuaternion(counterQ))
        // World-down now, in the glass's frame: the start's down, (0, dir, 0), turned back.
        pour.uDown.value.set(0, dir, 0).applyMatrix3(pour.uCounter.value)
        // The lower bulb's cone is held level the same way: what remains of the turn, undone.
        counterQ.setFromAxisAngle(flipAxis(k), Math.PI * inOut(p) - Math.PI)
        counterQ.premultiply(doneInv).multiply(done)
        pour.uLand.value.setFromMatrix4(counterM.makeRotationFromQuaternion(counterQ))
        flipQ.premultiply(stepQ.setFromAxisAngle(flipAxis(k), -Math.PI * inOut(p)))
        // Lifted off the floor to turn, and set back down.
        hourglass.position.y = 0.2 * Math.sin(Math.PI * p)
      } else {
        flipQ.premultiply(stepQ.setFromAxisAngle(flipAxis(k), -Math.PI))
      }
      pour.uPour.value = local - POUR_LEAD
      pour.uPourMs.value = CYCLE_POUR_MS
    }
    hourglass.quaternion.copy(flipQ)
  }

  // A skipped intro finishes the scan reveal and no more; the pour carries on from there.
  let skip = false
  let offset = 0
  const draw = (t: number): void => {
    uniforms.uTime.value = t
    pose(t)
    timeline(t)
    renderer.render(scene, camera)
  }

  return {
    introMs: SCAN_IN_MS,
    frame(t: number): void {
      if (skip) {
        skip = false
        offset = Math.max(0, SCAN_IN_MS - t)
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
      aimX = aimAt()
      applyView()
      camera.updateProjectionMatrix()
    },
    dispose(): void {
      for (const o of [glassGeo, floorGeo, sandGeo]) o.dispose()
      for (const m of [glassMat, floorMat, sandMat]) m.dispose()
    }
  }
}
