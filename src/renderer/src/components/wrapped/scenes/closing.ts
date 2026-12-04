/**
 * `closing`: the pull-back. The story ends inside the year - among this
 * year's sessions, one star each, on the same geometry as the Analytics
 * panel's Sphere (`buildConstellation`, radius is time, longitude is the
 * project) - close on the last session, where the year ended. Then the camera
 * tears backward out of it, stars rushing past and shrinking, until the whole
 * year is one object turning in the dark: a sphere with one hot light at its
 * heart, the first sessions of the year.
 *
 * Direction B: Rui Huang's look. Stars near-monochrome (the project colours
 * kept only as a tint), haze, and one hot light. It replaced a Powers of Ten
 * pull-out in labelled steps, which needed explaining.
 *
 * The camera never moves: the sphere is scaled instead. A hundredfold dolly
 * would fall outside `LENS`'s clipping range at one end or the other, and a
 * scaled scene projects exactly as a moved camera does.
 *
 * Draw calls: dust 1, rim 1, core 1, links 1, stars 1.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  CustomBlending,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  OneFactor,
  OneMinusSrcColorFactor,
  PlaneGeometry,
  Points,
  PointsMaterial,
  SphereGeometry,
  BackSide,
  Scene,
  ShaderMaterial,
  Vector3,
  Vector4
} from 'three'
import {
  RADIUS,
  armColours,
  buildConstellation,
  colourRanks,
  hash01,
  starRows
} from '@shared/constellation'
import { DRIFT, HAZE, HERO_GLOW } from '../look'
import { frameAt, freeCentre, houseCamera } from '../houseCamera'
import type { SceneFactory } from '../scene'

const DISTANCE = 30
const TILT = 0.32 // radians above the equator
const PULL_MS = 4600
/** The frame's height, in unscaled world units, where the pull-back starts. */
const START_SPAN = 5
/** Faint motes round each star: they carry no data, and make the year dense enough to be inside. */
const MIST = 4
/** How far the project colours are washed towards white: near-monochrome. */
const WASH = 0.6
const DUST = 900

const VERT = `
attribute vec3 color;
attribute float size;
attribute float bright;
uniform float uPixelRatio;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = color;
  vAlpha = 0.45 + 0.55 * bright;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  // Perspective size, so stars the camera passes close to rush by large.
  gl_PointSize = clamp(size * ${DISTANCE.toFixed(1)} / max(0.5, -mv.z), 1.5, 90.0) * uPixelRatio;
  gl_Position = projectionMatrix * mv;
}
`
const FRAG = `
uniform vec4 uText;
uniform float uFeather;
varying vec3 vColor;
varying float vAlpha;
// 0 inside a screen rectangle (x0, y0, x1, y1 in device pixels), rising to 1
// a feather's width outside it.
float clear(vec4 r) {
  vec2 p = gl_FragCoord.xy;
  vec2 d = max(max(r.xy - p, p - r.zw), 0.0);
  return smoothstep(0.0, uFeather, length(d));
}
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float d = dot(p, p);
  if (d > 1.0) discard;
  float core = exp(-d * 30.0);
  float body = exp(-d * 9.0) * 0.55;
  float halo = exp(-d * 2.6) * 0.16 * (1.0 - d);
  // Stars passing behind the slide's text sink to a glimmer, so it holds its
  // contrast while the year rushes past.
  float a = (core + body + halo) * vAlpha * mix(0.12, 1.0, clear(uText));
  vec3 c = mix(vColor * 1.1, vec3(1.0), clamp(core * 0.45, 0.0, 1.0));
  gl_FragColor = vec4(c * a, a);
}
`

const GLOW_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  // A billboard: the quad faces the camera wherever it is.
  vec4 centre = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec2 scale = vec2(length(modelViewMatrix[0].xyz), length(modelViewMatrix[1].xyz));
  gl_Position = projectionMatrix * (centre + vec4(position.xy * scale, 0.0, 0.0));
}
`
const RIM_VERT = `
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`
// The year's edge, seen from outside: a thin limb of light, as an atmosphere
// is lit at the horizon, so the cloud reads as one object.
const RIM_FRAG = `
uniform float uLevel;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  float rim = 1.0 - abs(dot(vNormal, vView));
  float a = pow(rim, 7.0) * 0.4 * uLevel;
  gl_FragColor = vec4(vec3(0.72, 0.78, 0.92) * a, 1.0);
}
`
const GLOW_FRAG = `
uniform vec3 uHot;
uniform float uLevel;
varying vec2 vUv;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float a = exp(-r * 9.0) * 1.4 + exp(-r * 3.2) * 0.35;
  gl_FragColor = vec4(uHot * a * uLevel, 1.0);
}
`

const createScene: SceneFactory = (ctx) => {
  const stars = starRows(ctx.rows, [])
  const cloud = buildConstellation(stars, stars, 'sphere')
  const accent = Object.values(ctx.palette.hues)[0] ?? '#5eead4'
  const colours = armColours(cloud.wedges, accent, colourRanks(stars))
  const n = cloud.stars.length

  const total = n * (1 + MIST)
  const pos = new Float32Array(total * 3)
  const col = new Float32Array(total * 3)
  const size = new Float32Array(total)
  const bright = new Float32Array(total)
  const c = new Color()
  const white = new Color('#e8ecf4')
  cloud.stars.forEach((s, i) => {
    const y = s.y - cloud.centreY
    pos.set([s.x, y, s.z], i * 3)
    c.set(colours[s.wedge]).lerp(white, WASH)
    col.set([c.r, c.g, c.b], i * 3)
    size[i] = 7 + 10 * (s.output ?? 0.3)
    bright[i] = s.recency
    for (let k = 0; k < MIST; k += 1) {
      const j = n + i * MIST + k
      const jitter = (salt: number): number => (hash01(i, salt + k) - 0.5) * 0.9
      pos.set([s.x + jitter(20), y + jitter(40), s.z + jitter(60)], j * 3)
      col.set([c.r, c.g, c.b], j * 3)
      size[j] = 3
      bright[j] = -0.3
    }
  })
  const starGeo = new BufferGeometry()
  starGeo.setAttribute('position', new BufferAttribute(pos, 3))
  starGeo.setAttribute('color', new BufferAttribute(col, 3))
  starGeo.setAttribute('size', new BufferAttribute(size, 1))
  starGeo.setAttribute('bright', new BufferAttribute(bright, 1))
  const starMat = new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uPixelRatio: { value: ctx.renderer.getPixelRatio() },
      uText: { value: new Vector4() },
      uFeather: { value: 60 }
    },
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcColorFactor
  })

  const linkPos = new Float32Array(cloud.links.length * 6)
  cloud.links.forEach((l, i) =>
    linkPos.set(
      [...pos.subarray(l.a * 3, l.a * 3 + 3), ...pos.subarray(l.b * 3, l.b * 3 + 3)],
      i * 6
    )
  )
  const linkGeo = new BufferGeometry()
  linkGeo.setAttribute('position', new BufferAttribute(linkPos, 3))
  const linkMat = new LineBasicMaterial({
    color: '#9aa3b5',
    transparent: true,
    opacity: 0.08,
    depthWrite: false
  })

  // The one hot light: the year's first sessions, at the heart of the sphere.
  const hot = new Color(HERO_GLOW)
  const glowGeo = new PlaneGeometry(1, 1)
  const glowMat = new ShaderMaterial({
    vertexShader: GLOW_VERT,
    fragmentShader: GLOW_FRAG,
    uniforms: { uHot: { value: new Vector3(hot.r, hot.g, hot.b) }, uLevel: { value: 1 } },
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false
  })
  const core = new Mesh(glowGeo, glowMat)
  core.scale.setScalar(RADIUS * 0.9)
  core.frustumCulled = false

  const rimGeo = new SphereGeometry(RADIUS * 1.04, 64, 32)
  const rimMat = new ShaderMaterial({
    vertexShader: RIM_VERT,
    fragmentShader: RIM_FRAG,
    uniforms: { uLevel: { value: 0 } },
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: BackSide
  })
  const rim = new Mesh(rimGeo, rimMat)

  const world = new Group()
  world.add(rim)
  world.add(core)
  world.add(new LineSegments(linkGeo, linkMat))
  world.add(new Points(starGeo, starMat))
  // Far dust on a shell behind everything, fixed: the sky the year turns against.
  const dustPos = new Float32Array(DUST * 3)
  for (let i = 0; i < DUST; i += 1) {
    const u = hash01(i, 11) * 2 - 1
    const a = hash01(i, 12) * Math.PI * 2
    const r = Math.sqrt(1 - u * u) * 180
    dustPos.set([Math.cos(a) * r, u * 180, Math.sin(a) * r], i * 3)
  }
  const dustGeo = new BufferGeometry()
  dustGeo.setAttribute('position', new BufferAttribute(dustPos, 3))
  const dustMat = new PointsMaterial({
    color: '#8d95a8',
    size: 1.3,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.4,
    depthWrite: false
  })
  const scene = new Scene()
  scene.background = new Color(HAZE)
  scene.add(new Points(dustGeo, dustMat))
  scene.add(world)

  const camera = houseCamera()
  camera.position.set(0, Math.sin(TILT) * DISTANCE, Math.cos(TILT) * DISTANCE)
  camera.lookAt(0, 0, 0)
  const centre = freeCentre(ctx.textBox)

  const frameHeight = (): number => 2 * DISTANCE * Math.tan(((camera.fov / 2) * Math.PI) / 180)
  // The whole year fits round the point it is centred on, clear of the text.
  const room = {
    x: 2 * Math.min(centre.x, 1 - centre.x) * 0.84,
    y: 2 * Math.min(centre.y, 1 - centre.y) * 0.84
  }
  const startScale = (): number => frameHeight() / START_SPAN
  const wholeScale = (): number =>
    Math.min(frameHeight() * room.y, frameHeight() * camera.aspect * room.x) / (RADIUS * 2)
  // Where it starts: the year's last session, on the rim where the year ended.
  const last = n > 0 ? n - 1 : 0
  const startAt = new Vector3(pos[last * 3] ?? 0, pos[last * 3 + 1] ?? 0, pos[last * 3 + 2] ?? 0)
  const middle = new Vector3()

  function resize(w: number, h: number): void {
    frameAt(camera, w, h, centre)
    const box = ctx.textBox
    const pr = ctx.renderer.getPixelRatio()
    starMat.uniforms.uFeather.value = 60 * pr
    ;(starMat.uniforms.uText.value as Vector4).set(
      box.left * w * pr,
      (1 - box.bottom) * h * pr,
      box.right * w * pr,
      (1 - box.top) * h * pr
    )
  }
  resize(ctx.width, ctx.height)

  const pivot = new Vector3()
  const up = new Vector3(0, 1, 0)
  /**
   * The pull-back at time t: the sphere's scale, eased on a log scale so the
   * rush is as fast at a thousand times as at ten, and the point it is held
   * on - the last session, sliding to the heart as the year comes into view.
   */
  function place(t: number): void {
    const u = Math.min(1, Math.max(0, t / PULL_MS))
    // Hard away, then braking: a cubic in and out, weighted to the start.
    const k = u < 0.4 ? 0.5 * Math.pow(u / 0.4, 3) : 1 - 0.5 * Math.pow((1 - u) / 0.6, 3)
    const from = startScale()
    const to = wholeScale()
    const s = Math.exp(Math.log(from) + (Math.log(to) - Math.log(from)) * k)
    const slide = k * k * (3 - 2 * k)
    pivot.copy(startAt).lerp(middle, slide)
    world.scale.setScalar(s)
    world.rotation.y = -(t / 1000) * DRIFT.orbit * 2
    pivot.applyAxisAngle(up, world.rotation.y).multiplyScalar(s)
    world.position.copy(pivot).negate()
    // The heart lights as the year comes into view.
    const out = Math.min(1, Math.max(0, (k - 0.5) / 0.5))
    glowMat.uniforms.uLevel.value = 0.25 + 0.75 * out
    // The edge only once outside it: from within, a shell is fog, not a horizon.
    rimMat.uniforms.uLevel.value = out * out
  }

  let skipped = false
  return {
    introMs: 0,
    frame(t) {
      place(skipped ? t + PULL_MS : t)
      ctx.renderer.render(scene, camera)
    },
    still() {
      place(PULL_MS)
      ctx.renderer.render(scene, camera)
    },
    resize,
    skipIntro() {
      skipped = true
    },
    dispose() {
      for (const g of [starGeo, linkGeo, dustGeo, glowGeo, rimGeo]) g.dispose()
      for (const m of [starMat, linkMat, dustMat, glowMat, rimMat]) m.dispose()
    }
  }
}

export default createScene
