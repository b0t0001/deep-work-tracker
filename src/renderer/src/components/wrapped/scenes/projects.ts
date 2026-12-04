/**
 * Projects: a megastructure district. One tower complex per project of the
 * year, as tall as its hours - a core, setback shafts, fins and a mast, every
 * face plated, ribbed and studded with thousands of lights. The tallest stands
 * at the end of the avenue and its crown is the one hot light in the haze; the
 * camera tears down the avenue at it and settles looking up.
 *
 * The look is Rui Huang's: enormous scale, dense detail, near-monochrome steel
 * in haze, one hot light. Everything dense is instanced.
 *
 * Draw calls: sky 1, ground 1, structure 1, lamps 1, traffic 1, core glow 1,
 * light shaft 1.
 */
import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  SphereGeometry,
  Vector3
} from 'three'
import { skyline } from '@shared/wrappedScenes/projects'
import { HERO_GLOW, HERO_GOLD, HAZE } from '../look'
import type { SceneFactory } from '../scene'
import { disposeAll, drift, lin, stage } from '../kitB'

/** The tallest complex, in world units: a city block is about 10. */
const TALLEST = 130
const AVENUE = 16
const PITCH = 30
const FLIGHT_MS = 2600
const MAX_GREEBLES = 9000
const MAX_LAMPS = 9000
const TRAFFIC = 2400

/** Haze with light scattered round the hot light, shared by every shader. */
const ATMOS_GLSL = /* glsl */ `
uniform vec3 uHaze;
uniform vec3 uScatter;
uniform vec3 uSun;
uniform vec2 uFog;
vec3 atmos(vec3 c, vec3 world) {
  vec3 ray = world - cameraPosition;
  float depth = length(ray);
  vec3 v = ray / depth;
  float s = max(dot(v, normalize(uSun - cameraPosition)), 0.0);
  vec3 fogc = uHaze + uScatter * (pow(s, 24.0) * 0.9 + pow(s, 6.0) * 0.06);
  // Distance haze, thicker near the ground.
  float f = smoothstep(uFog.x, uFog.y, depth);
  f = max(f, (1.0 - exp(-depth * 0.0035)) * exp(-max(world.y, 0.0) / 45.0));
  return mix(c, fogc, clamp(f, 0.0, 1.0));
}
`

const BLOCK_VERT = /* glsl */ `
attribute float aHero;
attribute float aKind;
attribute float aSeed;
attribute float aTop;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vHero;
varying float vKind;
varying float vSeed;
varying float vTop;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec4 w = m * vec4(position, 1.0);
  vNormal = normalize(mat3(m) * normal);
  vWorld = w.xyz;
  vHero = aHero;
  vKind = aKind;
  vSeed = aSeed;
  vTop = aTop;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`

const BLOCK_FRAG = /* glsl */ `
uniform vec3 uSteel;
uniform vec3 uWindow;
uniform vec3 uGlow;
uniform vec3 uHot;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vHero;
varying float vKind;
varying float vSeed;
varying float vTop;
${ATMOS_GLSL}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(cameraPosition - vWorld);
  vec3 l = normalize(uSun - vWorld);
  float side = step(abs(n.y), 0.5);
  float u = abs(n.x) > 0.5 ? vWorld.z : vWorld.x;
  vec2 face = vec2(u, vWorld.y);
  // Plating: panels of slightly different steel, dark seams between them.
  vec2 cell = floor(face / vec2(3.2, 2.4));
  vec2 seam = abs(fract(face / vec2(3.2, 2.4)) - 0.5);
  float plate = 0.75 + 0.5 * hash(cell + vSeed);
  float seams = smoothstep(0.47, 0.5, max(seam.x, seam.y));
  vec3 steel = uSteel * plate * (1.0 - 0.55 * seams);
  // Light: the hot light (falling off with distance), a cool sky above, and
  // a rim where a face turns away from the camera towards the light.
  float d = distance(uSun, vWorld);
  float hot = max(dot(n, l), 0.0) * 2600.0 / (d * d + 900.0);
  float rim = pow(1.0 - max(dot(n, v), 0.0), 4.0) * max(dot(-v, l), 0.0) * 0.6;
  vec3 col = steel * (0.05 + 0.08 * max(n.y, 0.0) + 0.04 * (1.0 - abs(n.y)))
    + steel * uHot * (hot + rim);
  if (abs(vKind - 1.0) > 0.5 && side > 0.5) {
    // Window bands: one floor in three, a quarter of the bays lit.
    float floorY = vWorld.y / 3.6;
    float band = step(0.62, fract(floorY)) * step(fract(floorY), 0.9);
    vec2 bay = vec2(floor(u / 1.6), floor(floorY));
    float lit = step(0.74, hash(bay + vSeed * 7.3));
    float bayEdge = step(0.15, fract(u / 1.6));
    vec3 win = mix(uWindow, uGlow * 1.3, vHero);
    col += win * band * bayEdge * lit * (0.55 + 0.45 * hash(bay.yx));
    // Ribs: every eighth panel column stands proud and darker.
    col *= 1.0 - 0.4 * step(7.0, mod(floor(u / 3.2) + vSeed, 8.0));
  }
  // The hero's crown is the hot light itself.
  col += uGlow * vHero * smoothstep(0.88, 0.99, vWorld.y / vTop) * 2.2;
  gl_FragColor = vec4(atmos(col, vWorld), 1.0);
  #include <colorspace_fragment>
}
`

const GROUND_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`

const GROUND_FRAG = /* glsl */ `
uniform vec3 uHot;
uniform float uAvenue;
varying vec3 vWorld;
${ATMOS_GLSL}
void main() {
  vec3 v = normalize(vWorld - cameraPosition);
  vec3 l = normalize(uSun - vWorld);
  // Wet deck: dark, with the hot light smeared along it.
  float spec = pow(max(dot(reflect(v, vec3(0.0, 1.0, 0.0)), l), 0.0), 60.0);
  vec2 g = abs(fract(vWorld.xz / 6.0) - 0.5);
  float grid = smoothstep(0.47, 0.5, max(g.x, g.y));
  vec3 col = vec3(0.012, 0.014, 0.018) * (1.0 + grid * 0.6) + uHot * spec * 0.9;
  float lane = step(abs(vWorld.x), uAvenue) * smoothstep(0.42, 0.5, abs(fract(vWorld.x / 4.0) - 0.5));
  col += vec3(0.05, 0.055, 0.065) * lane;
  gl_FragColor = vec4(atmos(col, vWorld), 1.0);
  #include <colorspace_fragment>
}
`

const SKY_FRAG = /* glsl */ `
uniform vec3 uHaze;
uniform vec3 uScatter;
uniform vec3 uSun;
varying vec3 vDir;
void main() {
  vec3 l = normalize(uSun - cameraPosition);
  float s = max(dot(normalize(vDir), l), 0.0);
  float horizon = exp(-abs(vDir.y) * 5.0);
  vec3 col = uHaze * (1.0 + 1.2 * horizon) + uScatter * (pow(s, 24.0) * 0.9 + pow(s, 6.0) * 0.06);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  // Centred on the camera and drawn at the far plane: a sky, not a ball.
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}
`

const LAMP_VERT = /* glsl */ `
attribute vec3 color;
attribute float size;
attribute float blink;
uniform float uScale;
uniform float uTime;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float on = blink > 0.0 ? step(0.82, fract(uTime * 0.0008 + blink)) : 1.0;
  float depth = max(1.0, -mv.z);
  // Haze swallows the far lamps.
  vColor = color * on * exp(-depth * 0.0018);
  gl_PointSize = clamp(size * uScale / depth, 1.2, 14.0);
  gl_Position = projectionMatrix * mv;
}
`

const LAMP_FRAG = /* glsl */ `
varying vec3 vColor;
void main() {
  float r = length(gl_PointCoord * 2.0 - 1.0);
  if (r > 1.0) discard;
  float a = 1.0 - smoothstep(0.2, 0.45, r) + exp(-r * r * 5.0) * 0.4;
  gl_FragColor = vec4(vColor * a, 1.0);
  #include <colorspace_fragment>
}
`

const TRAFFIC_VERT = /* glsl */ `
attribute vec3 color;
attribute vec3 lane;
uniform float uScale;
uniform float uTime;
uniform float uLength;
varying vec3 vColor;
void main() {
  // lane: x, height, speed (signed); position.z holds the phase.
  float z = mod(position.z + uTime * lane.z * 0.001, uLength) - 40.0;
  vec4 mv = modelViewMatrix * vec4(lane.x, lane.y, z, 1.0);
  float depth = max(1.0, -mv.z);
  vColor = color * exp(-depth * 0.002);
  gl_PointSize = clamp(0.5 * uScale / depth, 1.2, 9.0);
  gl_Position = projectionMatrix * mv;
}
`

const GLOW_VERT = /* glsl */ `
uniform float uScale;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(38.0 * uScale / max(1.0, -mv.z), 24.0, 900.0);
  gl_Position = projectionMatrix * mv;
}
`

const GLOW_FRAG = /* glsl */ `
uniform vec3 uGlow;
void main() {
  float r = length(gl_PointCoord * 2.0 - 1.0);
  if (r > 1.0) discard;
  float a = exp(-r * r * 9.0) * 1.6 + exp(-r * 3.2) * 0.35;
  gl_FragColor = vec4(mix(uGlow, vec3(1.0), exp(-r * r * 40.0)) * a * (1.0 - r), 1.0);
  #include <colorspace_fragment>
}
`

const SHAFT_VERT = /* glsl */ `
varying float vAlong;
varying float vEdge;
void main() {
  vAlong = uv.y;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vEdge = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
  gl_Position = projectionMatrix * mv;
}
`

const SHAFT_FRAG = /* glsl */ `
uniform vec3 uGlow;
varying float vAlong;
varying float vEdge;
void main() {
  float a = pow(vEdge, 3.0) * pow(1.0 - vAlong, 1.5) * 0.22;
  gl_FragColor = vec4(uGlow * a, 1.0);
  #include <colorspace_fragment>
}
`

/** A seeded random, so the district is the same city every time it opens. */
function rng(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

interface Block {
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
  hero: number
  kind: number
  seed: number
  top: number
}

const scene: SceneFactory = (ctx) => {
  const st = stage(ctx)
  const rand = rng(11)
  const towers = skyline(ctx.rows)
  if (towers.length === 0) towers.push({ name: '', hours: 1 })
  const max = towers[0].hours

  // The complexes: the tallest at the end of the avenue, the rest down both
  // sides, largest nearest it, so the avenue climbs to the hero.
  const blocks: Block[] = []
  let length = 0
  let heroTop = 0
  towers.forEach((t, i) => {
    const H = Math.max(6, (t.hours / max) * TALLEST)
    const F = 9 + 10 * Math.sqrt(t.hours / max)
    const hero = i === 0 ? 1 : 0
    const k = Math.ceil(i / 2)
    const side = i % 2 === 1 ? -1 : 1
    const x = hero ? 0 : side * (AVENUE + F / 2 + rand() * 4)
    const z = hero ? -F / 2 : 18 + (k - 1) * PITCH + rand() * 6
    length = Math.max(length, z)
    const mast = H > 20 ? H * 0.22 : 0
    const top = H + mast
    if (hero) heroTop = top
    const seed = i * 3.7 + 1
    const add = (bx: number, bz: number, w: number, h: number, d: number): void => {
      blocks.push({ x: x + bx, y: 0, z: z + bz, w, h, d, hero, kind: 0, seed, top })
    }
    add(0, 0, F, H, F)
    // Setback shafts at the corners, fins on two faces, a mast on top.
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1]
    ]) {
      add(sx * F * 0.42, sz * F * 0.42, F * 0.38, H * (0.45 + rand() * 0.4), F * 0.38)
    }
    add(F * 0.52, 0, F * 0.06, H * 0.92, F * 0.5)
    add(-F * 0.52, 0, F * 0.06, H * 0.8, F * 0.5)
    add(0, 0, F * 0.55, H * 1.04, F * 0.55)
    if (mast > 0) add(0, 0, F * 0.05, top, F * 0.05)
  })

  // Greebles: tanks, vents and conduits bolted to every structural face.
  const structural = blocks.slice()
  const faceArea = structural.reduce((s, b) => s + 2 * (b.w + b.d) * b.h, 0)
  const per = Math.min(1 / 22, MAX_GREEBLES / faceArea)
  for (const b of structural) {
    const n = Math.round(2 * (b.w + b.d) * b.h * per)
    for (let g = 0; g < n; g++) {
      const f = Math.floor(rand() * 4)
      const along = rand() - 0.5
      const y = rand() * b.h * 0.97
      const gw = 0.6 + rand() * 2.6
      const gh = 0.4 + rand() * (rand() < 0.15 ? 9 : 2)
      const gd = 0.3 + rand() * 1.4
      const onX = f < 2
      const sgn = f % 2 === 0 ? 1 : -1
      blocks.push({
        x: b.x + (onX ? sgn * (b.w / 2 + gd / 2) : along * b.w),
        y,
        z: b.z + (onX ? along * b.d : sgn * (b.d / 2 + gd / 2)),
        w: onX ? gd : gw,
        h: gh,
        d: onX ? gw : gd,
        hero: b.hero,
        kind: 1,
        seed: b.seed,
        top: b.top
      })
    }
  }

  // The district beyond: low massing that the haze takes, so the complexes
  // stand out of a city rather than out of nothing.
  for (let i = 0; i < 1400; i++) {
    const sx = rand() < 0.5 ? -1 : 1
    const bx = sx * (AVENUE + 110 + rand() * 420)
    const bz = -380 + rand() * (length + 700)
    const w = 6 + rand() * 18
    blocks.push({
      x: bx,
      y: 0,
      z: bz,
      w,
      h: 3 + Math.pow(rand(), 2) * 22,
      d: 6 + rand() * 18,
      hero: 0,
      kind: 2,
      seed: i,
      top: 30
    })
  }

  const sun = new Vector3(0, heroTop + 4, -10)
  const shared = {
    uHaze: {
      value: lin(HAZE)
        .multiplyScalar(1.3)
        .add(new Vector3(0.004, 0.006, 0.01))
    },
    uScatter: { value: lin('#ffd9a0') },
    uSun: { value: sun },
    uFog: { value: [80, length + 900] }
  }
  const hot = lin('#ffe6c2')

  const sky = new Mesh(
    new SphereGeometry(1, 32, 16),
    new ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: shared,
      side: BackSide,
      depthWrite: false
    })
  )
  sky.frustumCulled = false
  sky.renderOrder = -1
  st.scene.add(sky)

  const ground = new Mesh(
    new PlaneGeometry(4000, 4000),
    new ShaderMaterial({
      vertexShader: GROUND_VERT,
      fragmentShader: GROUND_FRAG,
      uniforms: { ...shared, uHot: { value: hot }, uAvenue: { value: AVENUE - 2 } }
    })
  )
  ground.rotation.x = -Math.PI / 2
  st.scene.add(ground)

  const box = new BoxGeometry(1, 1, 1)
  box.translate(0, 0.5, 0)
  const n = blocks.length
  const city = new InstancedMesh(
    box,
    new ShaderMaterial({
      vertexShader: BLOCK_VERT,
      fragmentShader: BLOCK_FRAG,
      uniforms: {
        ...shared,
        uSteel: { value: lin('#8d97a6') },
        uWindow: { value: lin('#9fb6d6') },
        uGlow: { value: lin(HERO_GLOW) },
        uHot: { value: hot }
      }
    }),
    n
  )
  const aHero = new Float32Array(n)
  const aKind = new Float32Array(n)
  const aSeed = new Float32Array(n)
  const aTop = new Float32Array(n)
  const m = new Matrix4()
  blocks.forEach((b, i) => {
    m.makeScale(b.w, b.h, b.d).setPosition(b.x, b.y, b.z)
    city.setMatrixAt(i, m)
    aHero[i] = b.hero
    aKind[i] = b.kind
    aSeed[i] = b.seed
    aTop[i] = b.top
  })
  box.setAttribute('aHero', new InstancedBufferAttribute(aHero, 1))
  box.setAttribute('aKind', new InstancedBufferAttribute(aKind, 1))
  box.setAttribute('aSeed', new InstancedBufferAttribute(aSeed, 1))
  box.setAttribute('aTop', new InstancedBufferAttribute(aTop, 1))
  city.frustumCulled = false
  st.scene.add(city)

  // Lamps: corner lights up every structure, beacons on the masts.
  const scale = { value: 1 }
  const time = { value: 0 }
  const lp: number[] = []
  const lc: number[] = []
  const ls: number[] = []
  const lb: number[] = []
  const cool = lin('#cfe0ff')
  const gold = lin(HERO_GOLD)
  const accent = lin(Object.values(ctx.palette.hues)[0] ?? '#ff4d5e')
  const lampEvery = Math.max(2.2, (structural.reduce((s, b) => s + b.h * 4, 0) / MAX_LAMPS) * 1.1)
  for (const b of structural) {
    const c = b.hero ? gold : cool
    for (const [cx, cz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1]
    ]) {
      for (let y = 1.5 + rand() * 2; y < b.h; y += lampEvery * (0.7 + rand() * 0.6)) {
        lp.push(b.x + (cx * b.w) / 2, y, b.z + (cz * b.d) / 2)
        const k = 0.35 + rand() * 0.65
        lc.push(c.x * k, c.y * k, c.z * k)
        ls.push(0.5 + rand() * 0.4)
        lb.push(0)
      }
    }
    if (b.w < 1.5 && b.h > 20) {
      lp.push(b.x, b.h + 0.5, b.z)
      lc.push(accent.x * 2, accent.y * 2, accent.z * 2)
      ls.push(1.4)
      lb.push(rand() + 0.01)
    }
  }
  const lampGeo = new BufferGeometry()
  lampGeo.setAttribute('position', new BufferAttribute(new Float32Array(lp), 3))
  lampGeo.setAttribute('color', new BufferAttribute(new Float32Array(lc), 3))
  lampGeo.setAttribute('size', new BufferAttribute(new Float32Array(ls), 1))
  lampGeo.setAttribute('blink', new BufferAttribute(new Float32Array(lb), 1))
  const additive = { transparent: true, depthWrite: false, blending: AdditiveBlending } as const
  const lamps = new Points(
    lampGeo,
    new ShaderMaterial({
      vertexShader: LAMP_VERT,
      fragmentShader: LAMP_FRAG,
      uniforms: { uScale: scale, uTime: time },
      ...additive
    })
  )
  lamps.frustumCulled = false
  st.scene.add(lamps)

  // Traffic down the avenue: white coming, red going.
  const tp = new Float32Array(TRAFFIC * 3)
  const tc = new Float32Array(TRAFFIC * 3)
  const tl = new Float32Array(TRAFFIC * 3)
  const runLength = length + 200
  for (let i = 0; i < TRAFFIC; i++) {
    const toward = rand() < 0.5
    const laneX = (toward ? 1 : -1) * (1.5 + Math.floor(rand() * 3) * 3.4)
    tp[i * 3 + 2] = rand() * runLength
    tl[i * 3] = laneX
    tl[i * 3 + 1] = 0.8
    tl[i * 3 + 2] = (toward ? 1 : -1) * (40 + rand() * 50)
    const c = toward ? cool : accent
    const k = toward ? 1.2 : 0.9
    tc.set([c.x * k, c.y * k, c.z * k], i * 3)
  }
  const trafficGeo = new BufferGeometry()
  trafficGeo.setAttribute('position', new BufferAttribute(tp, 3))
  trafficGeo.setAttribute('color', new BufferAttribute(tc, 3))
  trafficGeo.setAttribute('lane', new BufferAttribute(tl, 3))
  const traffic = new Points(
    trafficGeo,
    new ShaderMaterial({
      vertexShader: TRAFFIC_VERT,
      fragmentShader: LAMP_FRAG,
      uniforms: { uScale: scale, uTime: time, uLength: { value: runLength } },
      ...additive
    })
  )
  traffic.frustumCulled = false
  st.scene.add(traffic)

  // The hot light: a blazing core on the crown and a shaft up into the haze.
  const glowGeo = new BufferGeometry()
  glowGeo.setAttribute('position', new BufferAttribute(new Float32Array(sun.toArray()), 3))
  const glow = new Points(
    glowGeo,
    new ShaderMaterial({
      vertexShader: GLOW_VERT,
      fragmentShader: GLOW_FRAG,
      uniforms: { uScale: scale, uGlow: { value: lin(HERO_GLOW) } },
      ...additive
    })
  )
  glow.frustumCulled = false
  st.scene.add(glow)
  const shaftGeo = new CylinderGeometry(6, 1.2, 400, 24, 1, true)
  shaftGeo.translate(0, 200, 0)
  const shaft = new Mesh(
    shaftGeo,
    new ShaderMaterial({
      vertexShader: SHAFT_VERT,
      fragmentShader: SHAFT_FRAG,
      uniforms: { uGlow: { value: lin(HERO_GLOW) } },
      side: BackSide,
      ...additive
    })
  )
  shaft.position.copy(sun)
  st.scene.add(shaft)

  let height = ctx.height
  const setScale = (): void => {
    scale.value = (ctx.renderer.getPixelRatio() * height) / (2 * Math.tan((19 * Math.PI) / 180))
  }
  setScale()

  // The flight: in fast and low down the avenue, braking hard into a low
  // view looking up at the hero.
  const cam = st.camera
  const restDist = heroTop * 1.2 + 20
  const target = new Vector3(0, heroTop * 0.5, 0)
  const start = new Vector3(-3, 4, length + 260)
  const end = new Vector3()
  const look = new Vector3()
  let offset = 0
  let last = 0
  function pose(t: number): void {
    time.value = t
    const u = Math.min(1, t / FLIGHT_MS)
    const e = 1 - Math.pow(1 - u, 3)
    const d = drift(Math.max(0, t - FLIGHT_MS))
    const az = -0.12 + d.orbit
    end.set(Math.sin(az) * restDist, 12 + d.bob * restDist, Math.cos(az) * restDist)
    cam.position.lerpVectors(start, end, e)
    // A little lift mid-flight, so the run clears the traffic.
    cam.position.y += Math.sin(Math.PI * e) * 10
    look.set(0, 20 + (target.y - 20) * e, 0)
    cam.lookAt(look)
  }

  return {
    introMs: FLIGHT_MS,
    frame(t) {
      last = t
      pose(t + offset)
      ctx.renderer.render(st.scene, cam)
    },
    still() {
      pose(FLIGHT_MS + 1500)
      ctx.renderer.render(st.scene, cam)
    },
    skipIntro() {
      offset = Math.max(offset, FLIGHT_MS - last)
    },
    resize(width, h) {
      st.resize(width, h)
      height = h
      setScale()
    },
    dispose() {
      disposeAll(st.scene)
    }
  }
}

export default scene
