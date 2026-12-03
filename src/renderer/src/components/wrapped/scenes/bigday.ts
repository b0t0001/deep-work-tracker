/**
 * The biggest day: the heatmap flyby. The year's calendar is a city at night,
 * one block per day - a street of weeks running away from the camera, seven
 * rows of weekdays - each block as tall as that day's hours and lit as the
 * calendar shades it. A fast, low drone tears down the avenue between
 * Wednesday and Thursday from the far end of the year, brakes, and rises
 * beside the one tower burning gold: the slide's day.
 *
 * Direction B: Rui Huang's look. Near-monochrome blocks in haze, cool white
 * windows, and one hot light - the hero - which also pools on the street.
 * The drone always starts at the end of the year farther from the hero, so
 * the run is long whether the day was in January or December.
 *
 * Draw calls: ground 1, blocks 1, hero glow 1.
 */
import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector3
} from 'three'
import { yearCity } from '@shared/wrappedScenes/flyby'
import { DAILY_TARGET_HOURS } from '@shared/dayShade'
import { HAZE, HERO_GLOW } from '../look'
import type { SceneFactory } from '../scene'
import { drift, frameAt, freeCentre, houseCamera } from '../houseCamera'

/** World units of height per hour worked. */
const PER_HOUR = 0.42
/** A day with no work is a dark pad, not a hole in the grid. */
const PAD = 0.05
/** The extra width of the avenue between Wednesday and Thursday. */
const AVENUE = 1.6
const FLY_MS = 5200
const FOG_NEAR = 8
const FOG_FAR = 48

const FOG = `
uniform vec3 uHaze;
uniform float uFogNear;
uniform float uFogFar;
vec3 fogged(vec3 col, float dist) {
  return mix(col, uHaze, smoothstep(uFogNear, uFogFar, dist));
}
`

const BLOCK_VERT = `
attribute float aHours;
attribute float aHero;
attribute float aSeed;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vHours;
varying float vHero;
varying float vSeed;
void main() {
  vLocal = position;
  vNormal = normal;
  vHours = aHours;
  vHero = aHero;
  vSeed = aSeed;
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const BLOCK_FRAG = `
uniform float uTarget;
uniform vec3 uHot;
uniform vec3 uHeroLight;
uniform float uFlicker;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vHours;
varying float vHero;
varying float vSeed;
${FOG}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + vSeed * 17.3) * 43758.5453); }
void main() {
  // The calendar's own shade: share of the daily target, so a 4 h day is full.
  float shade = vHours > 0.0 ? mix(0.18, 1.0, clamp(vHours / uTarget, 0.0, 1.0)) : 0.0;
  // Facades are near-black, a touch lighter up high where the haze catches them.
  vec3 facade = vec3(0.05, 0.055, 0.065) * (0.55 + 0.45 * clamp(vWorld.y / 4.0, 0.0, 1.0));
  vec3 lamp = vec3(0.8, 0.86, 1.0);
  vec3 col = facade;
  bool top = vNormal.y > 0.5;
  // Windows: a fine grid across each face, eight bays and a floor every 0.085.
  float across = abs(vNormal.x) > 0.5 ? vLocal.z : vLocal.x;
  vec2 g = vec2((across + 0.5) * 8.0, vWorld.y / 0.085);
  vec2 cell = floor(g) + vec2(vNormal.x, vNormal.z) * 9.0;
  vec2 f = fract(g);
  float pane = step(0.22, f.x) * step(f.x, 0.78) * step(0.3, f.y) * step(f.y, 0.7);
  float side = step(abs(vNormal.y), 0.5);
  if (top) {
    col += lamp * 0.08 * shade;
  } else if (vHours > 0.0) {
    float lit = step(hash(cell), 0.12 + 0.45 * shade);
    float level = mix(0.25, 0.85, hash(cell + 3.7));
    col += lamp * pane * lit * level * (0.4 + 0.6 * shade) * side;
  }
  // Light from the hero, falling off with distance: the one hot source.
  float d = length(vWorld - uHeroLight);
  col += uHot * 0.45 * exp(-d * 0.4) * (0.3 + 0.7 * max(0.0, dot(vNormal, normalize(uHeroLight - vWorld))));
  if (vHero > 0.5) {
    // The hero burns: nearly every window lit gold, the facade warm, the top white-hot.
    float level = mix(0.6, 1.0, hash(cell + 1.3)) * step(hash(cell + 7.1), 0.92);
    col = mix(uHot * 0.22, uHot * 1.5 * uFlicker * level, pane * side);
    if (top) col = vec3(1.0, 0.95, 0.85) * 1.8;
  }
  gl_FragColor = vec4(fogged(col, length(vWorld - cameraPosition)), 1.0);
}
`

const GROUND_VERT = `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const GROUND_FRAG = `
uniform vec3 uHot;
uniform vec3 uHeroLight;
varying vec3 vWorld;
${FOG}
void main() {
  vec3 col = uHaze * 1.4;
  // The hero's light pooled on the wet street.
  float d = length(vWorld.xz - uHeroLight.xz);
  col += uHot * (exp(-d * 0.45) * 0.55 + exp(-d * 2.2) * 0.6);
  gl_FragColor = vec4(fogged(col, length(vWorld - cameraPosition)), 1.0);
}
`

const GLOW_FRAG = `
uniform vec3 uHot;
uniform float uFlicker;
varying vec2 vUv;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float a = exp(-r * 4.0) * 0.9 + exp(-r * 12.0);
  gl_FragColor = vec4(uHot * a * uFlicker, 1.0);
}
`

const GLOW_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  // A billboard: the quad faces the camera wherever it is.
  vec4 centre = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec2 scale = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
  gl_Position = projectionMatrix * (centre + vec4(position.xy * scale, 0.0, 0.0));
}
`

const createScene: SceneFactory = (ctx) => {
  const scene = new Scene()
  scene.background = new Color(HAZE)
  const camera = houseCamera()
  const city = yearCity(ctx.rows, ctx.year)

  const hot = new Color(HERO_GLOW)
  const fogUniforms = {
    uHaze: { value: new Color(HAZE) },
    uFogNear: { value: FOG_NEAR },
    uFogFar: { value: FOG_FAR }
  }
  const shared = {
    uHot: { value: new Vector3(hot.r, hot.g, hot.b) },
    uHeroLight: { value: new Vector3() },
    uFlicker: { value: 1 }
  }

  const rowZ = (weekday: number): number => weekday + (weekday >= 3 ? AVENUE : 0)
  const avenueZ = 2 + (1 + AVENUE) / 2
  const blocks = city?.blocks ?? []
  const heroBlock = city ? blocks[city.hero] : undefined
  const weeks = city?.weeks ?? 1

  const boxGeo = new BoxGeometry(1, 1, 1)
  boxGeo.translate(0, 0.5, 0)
  const blockMat = new ShaderMaterial({
    vertexShader: BLOCK_VERT,
    fragmentShader: BLOCK_FRAG,
    uniforms: { ...fogUniforms, ...shared, uTarget: { value: DAILY_TARGET_HOURS } }
  })
  const mesh = new InstancedMesh(boxGeo, blockMat, Math.max(1, blocks.length))
  mesh.count = blocks.length
  const hoursAttr = new Float32Array(Math.max(1, blocks.length))
  const heroAttr = new Float32Array(Math.max(1, blocks.length))
  const seedAttr = new Float32Array(Math.max(1, blocks.length))
  const m = new Matrix4()
  blocks.forEach((b, i) => {
    const h = b.hours > 0 ? 0.08 + b.hours * PER_HOUR : PAD
    m.makeScale(0.78, h, 0.78).setPosition(b.week, 0, rowZ(b.weekday))
    mesh.setMatrixAt(i, m)
    hoursAttr[i] = b.hours
    heroAttr[i] = city && i === city.hero ? 1 : 0
    seedAttr[i] = (i * 0.6180339) % 1
  })
  boxGeo.setAttribute('aHours', new InstancedBufferAttribute(hoursAttr, 1))
  boxGeo.setAttribute('aHero', new InstancedBufferAttribute(heroAttr, 1))
  boxGeo.setAttribute('aSeed', new InstancedBufferAttribute(seedAttr, 1))
  mesh.frustumCulled = false
  scene.add(mesh)

  const groundGeo = new PlaneGeometry(weeks + 80, 80)
  groundGeo.rotateX(-Math.PI / 2)
  const groundMat = new ShaderMaterial({
    vertexShader: GROUND_VERT,
    fragmentShader: GROUND_FRAG,
    uniforms: { ...fogUniforms, ...shared }
  })
  const ground = new Mesh(groundGeo, groundMat)
  ground.position.set(weeks / 2, 0, avenueZ)
  scene.add(ground)

  const heroX = heroBlock?.week ?? 0
  const heroZ = heroBlock ? rowZ(heroBlock.weekday) : 0
  const heroTop = heroBlock ? 0.08 + heroBlock.hours * PER_HOUR : 1
  shared.uHeroLight.value.set(heroX, heroTop * 0.7, heroZ)

  const glowGeo = new PlaneGeometry(1, 1)
  const glowMat = new ShaderMaterial({
    vertexShader: GLOW_VERT,
    fragmentShader: GLOW_FRAG,
    uniforms: shared,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false
  })
  const glow = new Mesh(glowGeo, glowMat)
  glow.position.set(heroX, heroTop + 0.2, heroZ)
  glow.scale.setScalar(5.5)
  glow.frustumCulled = false
  scene.add(glow)

  // The run: from the end of the year farther from the hero, down the avenue.
  const dir = heroX < weeks / 2 ? -1 : 1
  const startX = dir < 0 ? weeks + 4 : -4
  const stopX = heroX - dir * 12
  const endEye = new Vector3(
    stopX,
    Math.max(4, heroTop * 1.15 + 1.2),
    avenueZ + (heroZ < avenueZ ? 5 : -5)
  )
  const endTarget = new Vector3(heroX, heroTop * 0.45, heroZ)
  const eye = new Vector3()
  const target = new Vector3()
  const ahead = new Vector3()

  function pose(u: number): void {
    // Hard out of the gate, braking all the way: the drone arrives fast.
    const k = 1 - Math.pow(1 - u, 3)
    const rise = smooth(0.55, 1, u)
    eye.set(
      startX + (stopX - startX) * k,
      0.7 + (endEye.y - 0.7) * rise,
      avenueZ + (endEye.z - avenueZ) * rise
    )
    ahead.set(eye.x + dir * 12, 0.5, avenueZ)
    target.copy(ahead).lerp(endTarget, smooth(0.3, 0.95, u))
  }

  let width = ctx.width
  let height = ctx.height
  function resize(w: number, h: number): void {
    width = w
    height = h
    frameAt(camera, width, height, freeCentre(ctx.textBox))
  }
  resize(width, height)

  let skipped = false

  function render(t: number): void {
    shared.uFlicker.value = 0.92 + 0.08 * Math.sin(t * 0.011) * Math.sin(t * 0.0037)
    ctx.renderer.render(scene, camera)
  }

  return {
    introMs: 0,
    frame(t) {
      const time = skipped ? t + FLY_MS : t
      const u = Math.min(1, time / FLY_MS)
      pose(u)
      if (u < 1) {
        camera.position.copy(eye)
        camera.lookAt(target)
        // A drone banks into the swerve up off the street.
        camera.rotateZ(Math.sin(Math.PI * smooth(0.45, 1, u)) * 0.12 * dir)
      } else {
        drift(camera, eye, target, (time - FLY_MS) / 1000)
      }
      render(time)
    },
    still() {
      pose(1)
      camera.position.copy(eye)
      camera.lookAt(target)
      shared.uFlicker.value = 1
      ctx.renderer.render(scene, camera)
    },
    resize,
    skipIntro() {
      skipped = true
    },
    dispose() {
      for (const g of [boxGeo, groundGeo, glowGeo]) g.dispose()
      for (const mat of [blockMat, groundMat, glowMat]) mat.dispose()
      mesh.dispose()
    }
  }
}

function smooth(a: number, b: number, x: number): number {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return k * k * (3 - 2 * k)
}

export default createScene
