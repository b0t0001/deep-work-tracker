/**
 * Projects: a skyline, one tower per project of the year, as tall as its
 * hours. The tallest stands at the end of the avenue in gold - Metropolis's
 * New Tower of Babel - and a drone flies down the avenue and lands on it.
 *
 * The nod is Lang's *Metropolis* (1927): stepped Art Deco setbacks, ribbed
 * pilasters, towers lit from the street, searchlights, a silver monochrome
 * with one thread of gold.
 *
 * Draw calls: towers 1, ground 1, beams 1, drone 2.
 */
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  Vector3
} from 'three'
import { skyline } from '@shared/wrappedScenes/projects'
import { HERO_GLOW, HERO_GOLD } from '../look'
import type { SceneFactory } from '../scene'
import { FOG_GLSL, disposeAll, drift, fogUniforms, lin, skyDome, smooth, stage } from '../kitB'

/** The tallest tower, in world units. */
const TALLEST = 20
/** Avenue spacing between tower rows. */
const ROW = 3.8
/** The drone's flight, then the camera settling. */
const FLIGHT_MS = 3400
const SETTLE_MS = 1600
const BEAMS = 5
const BEAM_LEN = 70

const TOWER_VERT = /* glsl */ `
attribute float aHero;
attribute float aSeed;
attribute float aTop;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vHero;
varying float vSeed;
varying float vTop;
varying float vDepth;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec4 w = m * vec4(position, 1.0);
  vNormal = normalize(mat3(m) * normal);
  vWorld = w.xyz;
  vHero = aHero;
  vSeed = aSeed;
  vTop = aTop;
  vec4 mv = viewMatrix * w;
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`

const TOWER_FRAG = /* glsl */ `
uniform vec3 uStone;
uniform vec3 uWindow;
uniform vec3 uGold;
uniform vec3 uGlow;
uniform vec3 uKey;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vHero;
varying float vSeed;
varying float vTop;
varying float vDepth;
${FOG_GLSL}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec3 n = normalize(vNormal);
  float key = 0.25 + 0.75 * max(dot(n, uKey), 0.0);
  float h = vWorld.y / vTop;
  // Lit from the street, as Metropolis's towers are: bright feet, dark crowns.
  float street = 0.5 * exp(-h * 2.6);
  vec3 body = mix(uStone, uGold * 0.75, vHero);
  vec3 col = body * (0.16 * key + street);
  if (abs(n.y) < 0.5) {
    float u = abs(n.x) > 0.5 ? vWorld.z : vWorld.x;
    vec2 cell = vec2(u * 4.2, vWorld.y * 3.0);
    vec2 f = fract(cell);
    float win = step(0.28, f.x) * step(f.x, 0.72) * step(0.22, f.y) * step(f.y, 0.78);
    // Pilasters: every fourth column is a rib, not a window.
    float rib = step(2.0, mod(floor(cell.x), 3.0));
    float lit = step(0.58, hash(floor(cell) + vSeed * 13.7));
    vec3 light = mix(uWindow, uGlow, vHero);
    col = mix(col, light * (0.3 + 0.9 * lit), win * (1.0 - rib) * (0.08 + 0.92 * lit) * (0.45 + 0.55 * vHero + 0.4 * exp(-h * 2.0)));
    col *= 1.0 - 0.35 * rib;
  } else {
    col *= 1.15;
  }
  // The hero's crown and spire burn.
  col += uGlow * vHero * smoothstep(0.82, 1.05, h) * 0.9;
  gl_FragColor = vec4(haze(col, vDepth), 1.0);
  #include <colorspace_fragment>
}
`

const GROUND_VERT = /* glsl */ `
varying vec3 vWorld;
varying float vDepth;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vec4 mv = viewMatrix * w;
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`

const GROUND_FRAG = /* glsl */ `
uniform vec3 uLine;
uniform vec3 uGlow;
uniform float uTime;
uniform float uLength;
uniform vec3 uHorizon;
varying vec3 vWorld;
varying float vDepth;
${FOG_GLSL}
void main() {
  vec3 col = uHaze * 1.4;
  // A faint street grid.
  vec2 g = abs(fract(vWorld.xz / ${ROW.toFixed(1)} + 0.5) - 0.5);
  float grid = 1.0 - smoothstep(0.0, 0.025, min(g.x, g.y));
  col += uLine * grid * 0.05;
  // The avenue: two lanes of light running to the tower.
  float lane = exp(-pow((abs(vWorld.x) - 0.55) * 9.0, 2.0));
  float on = step(vWorld.z, uLength) * step(-1.5, vWorld.z);
  float dash = 0.55 + 0.45 * step(0.5, fract(vWorld.z * 0.35 + uTime * 0.0006 * sign(vWorld.x)));
  col += uLine * lane * on * dash * 0.35;
  // The pool of light at the foot of the tower.
  col += uGlow * exp(-dot(vWorld.xz, vWorld.xz) * 0.06) * 0.22;
  // Far ground melts into the horizon band rather than into black, so the
  // plane's edge never shows.
  gl_FragColor = vec4(mix(col, uHorizon, smoothstep(uFog.x, uFog.y, vDepth)), 1.0);
  #include <colorspace_fragment>
}
`

const BEAM_VERT = /* glsl */ `
varying float vAlong;
varying float vEdge;
varying float vDepth;
void main() {
  vAlong = position.y / ${BEAM_LEN.toFixed(1)};
  mat4 m = modelMatrix * instanceMatrix;
  vec4 mv = viewMatrix * m * vec4(position, 1.0);
  vec3 nv = normalize(mat3(viewMatrix) * mat3(m) * normal);
  vEdge = abs(dot(nv, normalize(-mv.xyz)));
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`

const BEAM_FRAG = /* glsl */ `
uniform vec3 uBeam;
uniform float uFade;
varying float vAlong;
varying float vEdge;
varying float vDepth;
${FOG_GLSL}
void main() {
  float a = pow(1.0 - vAlong, 1.3) * smoothstep(0.0, 0.08, vAlong) * pow(vEdge, 3.0) * 0.06 * uFade;
  a *= 1.0 - smoothstep(uFog.x, uFog.y * 1.4, vDepth);
  gl_FragColor = vec4(uBeam * a, 1.0);
  #include <colorspace_fragment>
}
`

const LIGHT_VERT = /* glsl */ `
attribute vec3 color;
attribute float phase;
uniform float uTime;
uniform float uScale;
varying vec3 vColor;
varying float vOn;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vColor = color;
  vOn = 0.35 + 0.65 * step(0.75, fract(uTime * 0.0011 + phase));
  gl_PointSize = clamp(uScale / max(0.1, -mv.z), 2.0, 22.0);
  gl_Position = projectionMatrix * mv;
}
`

const LIGHT_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vOn;
void main() {
  float r = length(gl_PointCoord * 2.0 - 1.0);
  if (r > 1.0) discard;
  float a = (1.0 - smoothstep(0.25, 0.35, r) + exp(-r * r * 6.0) * 0.5) * vOn;
  gl_FragColor = vec4(mix(vColor, vec3(1.0), 0.3 * (1.0 - r)) * a, 1.0);
  #include <colorspace_fragment>
}
`

const scene: SceneFactory = (ctx) => {
  const st = stage(ctx)
  let height = ctx.height
  const towers = skyline(ctx.rows)
  if (towers.length === 0) towers.push({ name: '', hours: 1 })
  const max = towers[0].hours

  // Tallest at the end of the avenue; the rest alternate sides towards the
  // camera, the bigger ones nearest it, so the avenue climbs to the hero.
  const tiers: Array<{
    x: number
    z: number
    w: number
    y0: number
    h: number
    hero: number
    top: number
    seed: number
  }> = []
  let length = 0
  towers.forEach((t, i) => {
    const H = Math.max(0.8, (t.hours / max) * TALLEST)
    const hero = i === 0 ? 1 : 0
    const k = Math.ceil(i / 2)
    const side = i % 2 === 1 ? -1 : 1
    const x = i === 0 ? 0 : side * (3.3 + ((i * 37) % 7) * 0.08)
    const z = i === 0 ? 0 : 3.2 + (k - 1) * ROW
    length = Math.max(length, z)
    const w = i === 0 ? 2.6 : 1.7 + ((i * 53) % 5) * 0.1
    const spire = H > 3 ? Math.min(0.3 * H, 4) : 0
    const top = H + spire
    const seed = i + 1
    // Setbacks: base, middle, crown, spire.
    tiers.push({ x, z, w, y0: 0, h: 0.62 * H, hero, top, seed })
    tiers.push({ x, z, w: 0.78 * w, y0: 0.62 * H, h: 0.24 * H, hero, top, seed })
    tiers.push({ x, z, w: 0.52 * w, y0: 0.86 * H, h: 0.14 * H, hero, top, seed })
    if (spire > 0) tiers.push({ x, z, w: 0.1 * w, y0: H, h: spire, hero, top, seed })
  })
  const heroTop = tiers.filter((t) => t.hero === 1).reduce((a, t) => Math.max(a, t.y0 + t.h), 0)
  const depth = length + 60

  const box = new BoxGeometry(1, 1, 1)
  box.translate(0, 0.5, 0)
  const fog = fogUniforms(depth)
  const towerMat = new ShaderMaterial({
    vertexShader: TOWER_VERT,
    fragmentShader: TOWER_FRAG,
    uniforms: {
      ...fog,
      uStone: { value: lin('#8d94a1') },
      uWindow: { value: lin('#e3e9f2') },
      uGold: { value: lin(HERO_GOLD) },
      uGlow: { value: lin(HERO_GLOW) },
      uKey: { value: new Vector3(-0.6, 0.45, 0.65).normalize() }
    }
  })
  const city = new InstancedMesh(box, towerMat, tiers.length)
  const heroA = new Float32Array(tiers.length)
  const seedA = new Float32Array(tiers.length)
  const topA = new Float32Array(tiers.length)
  const m = new Matrix4()
  tiers.forEach((t, i) => {
    m.makeScale(t.w, t.h, t.w).setPosition(t.x, t.y0, t.z)
    city.setMatrixAt(i, m)
    heroA[i] = t.hero
    seedA[i] = t.seed
    topA[i] = t.top
  })
  box.setAttribute('aHero', new InstancedBufferAttribute(heroA, 1))
  box.setAttribute('aSeed', new InstancedBufferAttribute(seedA, 1))
  box.setAttribute('aTop', new InstancedBufferAttribute(topA, 1))
  city.frustumCulled = false
  st.scene.add(city)

  const horizon = lin('#232833')
  const groundMat = new ShaderMaterial({
    vertexShader: GROUND_VERT,
    fragmentShader: GROUND_FRAG,
    uniforms: {
      ...fog,
      uLine: { value: lin('#c9d2e0') },
      uGlow: { value: lin('#e8ecf4') },
      uTime: { value: 0 },
      uLength: { value: length + 6 },
      uHorizon: { value: horizon }
    }
  })
  const ground = new Mesh(new PlaneGeometry(depth * 2.4, depth * 2.4), groundMat)
  ground.rotation.x = -Math.PI / 2
  st.scene.add(ground)

  // The sky: haze overhead, a faint silver band of city light on the horizon.
  st.scene.add(skyDome(depth * 1.3, horizon))

  // Searchlights behind the tower, sweeping the sky.
  const cone = new CylinderGeometry(3.2, 0.12, BEAM_LEN, 24, 1, true)
  cone.translate(0, BEAM_LEN / 2, 0)
  const beamMat = new ShaderMaterial({
    vertexShader: BEAM_VERT,
    fragmentShader: BEAM_FRAG,
    uniforms: { ...fog, uBeam: { value: lin('#dfe6f2') }, uFade: { value: 1 } },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide
  })
  const beams = new InstancedMesh(cone, beamMat, BEAMS)
  beams.frustumCulled = false
  st.scene.add(beams)
  const beamBase = Array.from({ length: BEAMS }, (_, i) => {
    const a = (i / (BEAMS - 1) - 0.5) * 2
    return new Vector3(a * 14, 0, -6 - Math.abs(a) * 5)
  })
  const pivot = new Object3D()
  function aimBeams(t: number): void {
    for (let i = 0; i < BEAMS; i++) {
      const s = t / 1000
      pivot.position.copy(beamBase[i])
      pivot.rotation.set(
        -0.28 + 0.1 * Math.sin(s * 0.21 + i * 2.1),
        0,
        (i / (BEAMS - 1) - 0.5) * 0.9 + 0.32 * Math.sin(s * 0.17 + i * 1.3)
      )
      pivot.updateMatrix()
      beams.setMatrixAt(i, pivot.matrix)
    }
    beams.instanceMatrix.needsUpdate = true
  }

  // The drone: a dark body and three lights, white and two spectrum accents.
  const drone = new Mesh(
    new BoxGeometry(0.55, 0.1, 0.55),
    new MeshBasicMaterial({ color: '#15171c' })
  )
  const lightGeo = new BufferGeometry()
  lightGeo.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([0, 0.12, 0, -0.32, 0, 0, 0.32, 0, 0]), 3)
  )
  const spec = ctx.palette.spectrum
  const c0 = lin(spec[0] ?? '#ff5a5a')
  const c1 = lin(spec[Math.min(2, spec.length - 1)] ?? '#5affa0')
  lightGeo.setAttribute(
    'color',
    new BufferAttribute(new Float32Array([1, 1, 1, c0.x, c0.y, c0.z, c1.x, c1.y, c1.z]), 3)
  )
  lightGeo.setAttribute('phase', new BufferAttribute(new Float32Array([0, 0.33, 0.66]), 1))
  const lightMat = new ShaderMaterial({
    vertexShader: LIGHT_VERT,
    fragmentShader: LIGHT_FRAG,
    uniforms: { uTime: { value: 0 }, uScale: { value: 1 } },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending
  })
  const lights = new Points(lightGeo, lightMat)
  lights.frustumCulled = false
  drone.add(lights)
  st.scene.add(drone)

  const landing = new Vector3(0, heroTop + 0.06, 0)
  const flight = new CatmullRomCurve3([
    new Vector3(0, 3.2, length + 16),
    new Vector3(0, 3.8, length * 0.55 + 4),
    new Vector3(0, 6, 6),
    new Vector3(0.6, heroTop * 0.75, 3),
    new Vector3(0.2, heroTop + 1.6, 1),
    landing
  ])

  // Where the camera rests: a three-quarter view down the avenue at the tower.
  const target = new Vector3(0, heroTop * 0.58, 0)
  const dist = (heroTop * 0.62) / Math.tan(((38 / 2) * Math.PI) / 180) + 4
  const rest = (orbit: number): Vector3 =>
    new Vector3(Math.sin(0.55 + orbit) * dist, target.y + dist * 0.2, Math.cos(0.55 + orbit) * dist)

  const cam = st.camera
  const p = new Vector3()
  const look = new Vector3()
  let offset = 0
  let last = 0

  function pose(t: number): void {
    const u = smooth(t / FLIGHT_MS)
    flight.getPointAt(u, p)
    drone.position.copy(p)
    drone.rotation.y = t * 0.0004
    // Chase: behind and above the drone.
    const chase = new Vector3(p.x + 0.8, p.y + 1.4, p.z + 6.5)
    const settle = smooth((t - FLIGHT_MS * 0.7) / SETTLE_MS)
    const d = drift(Math.max(0, t - FLIGHT_MS - SETTLE_MS))
    cam.position.lerpVectors(chase, rest(d.orbit), settle)
    cam.position.y += d.bob * dist
    look.lerpVectors(p, target, settle)
    cam.lookAt(look)
    aimBeams(t)
    groundMat.uniforms.uTime.value = t
    lightMat.uniforms.uTime.value = t
    lightMat.uniforms.uScale.value = (ctx.renderer.getPixelRatio() * height) / 9
  }

  return {
    introMs: FLIGHT_MS,
    frame(t) {
      last = t
      pose(t + offset)
      ctx.renderer.render(st.scene, cam)
    },
    still() {
      pose(FLIGHT_MS + SETTLE_MS + 2000)
      ctx.renderer.render(st.scene, cam)
    },
    skipIntro() {
      offset = Math.max(offset, FLIGHT_MS + SETTLE_MS - last)
    },
    resize(width, h) {
      st.resize(width, h)
      height = h
    },
    dispose() {
      disposeAll(st.scene)
    }
  }
}

export default scene
