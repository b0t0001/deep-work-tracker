/**
 * `course`: a walk under cherry blossoms, looking straight up. This file is the
 * sky and its light; the trees (Task 5) and petals (Task 6) are drawn between
 * and over them. The approved mockup is `notes/wrapped-frames/proto/12-course-
 * blossom-walk.html`.
 *
 * The sun is fixed in the world, so its screen position S swings round the view
 * as the path turns. Everything is derived from the camera's walk (`pathAt`),
 * nothing is stepped per frame.
 *
 * Draw order (`renderOrder`): 0 sky, 1 beams and the sun's burst, [2 canopy,
 * Task 5], 3 the warm light over the canopy, 4 the long rays.
 *
 * Contrast: under every measured text line plus 2.5% W the sky shader mixes its
 * own colour toward the pale stop, feathered by `uSoft`, so ink holds 4.5:1 over
 * the dark outer stops. The scene changes its own art; nothing is laid over text.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector4
} from 'three'
import { SPEED, beam, gust, pathAt } from '@shared/wrappedScenes/walk'
import { TEXT_LINES, display, lineRects, placeRects } from '../contrast'
import { warmUp } from '../sceneKitA'
import type { SceneFactory } from '../scene'
import { blossomAtlas } from './blossom/atlas'

const INTRO_MS = 1500
const SKIP_EASE_MS = 350
const COMPILE_DEADLINE_MS = 700
/** The reduced-motion still: walked eight units, beams at 4 s. */
const STILL_S = 8
const STILL_MS = 4000
/** The sun in the world, as (ahead, left) of the camera at heading 0. */
const SUN: [number, number] = [0.55, -0.25]
const BEAMS = 230
const BURST = 48
const RAYS = 40
const TAU = 6.2832

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x))
const easeOut = (x: number): number => 1 - Math.pow(1 - clamp01(x), 3)
const smooth = (x: number): number => {
  x = clamp01(x)
  return x * x * (3 - 2 * x)
}

const SKY_VERT = /* glsl */ `
void main(){ gl_Position = vec4(position.xy, 0., 1.); }
`

// The mockup's createRadialGradient(S, 0, O, .85W): circles slide from S to O while growing.
const SKY_FRAG = /* glsl */ `
uniform vec2 uRes;uniform vec2 uS;uniform vec2 uO;uniform float uR;uniform float uSoft;
uniform vec3 uC0;uniform vec3 uC1;uniform vec3 uC2;uniform vec3 uC3;
uniform vec4 uRect[${TEXT_LINES.length}];
float quiet(){
  float pad=0.025*uRes.x,m=0.;
  for(int i=0;i<${TEXT_LINES.length};i++){
    vec4 r=uRect[i];
    vec2 o=max(max(r.xy-gl_FragCoord.xy,gl_FragCoord.xy-r.zw),0.);
    m=max(m,1.-smoothstep(pad,pad+uSoft,length(o)));
  }
  return m;
}
void main(){
  vec2 p=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);
  vec2 d=uO-uS,q=p-uS;
  float a=dot(d,d)-uR*uR,qd=dot(q,d);
  float t=clamp((qd-sqrt(max(qd*qd-a*dot(q,q),0.)))/a,0.,1.);
  vec3 c=mix(uC0,uC1,smoothstep(0.,.12,t));
  c=mix(c,uC2,smoothstep(.12,.4,t));
  c=mix(c,uC3,smoothstep(.4,1.,t));
  c=mix(c,uC1,quiet());
  gl_FragColor=vec4(c,1.);
}
`

const WARM_FRAG = /* glsl */ `
uniform vec2 uRes;uniform vec2 uS;uniform float uR;uniform float uK;uniform vec3 uC;
void main(){
  vec2 p=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);
  float f=1.-clamp(length(p-uS)/uR,0.,1.);
  gl_FragColor=vec4(uC,uK*f);
}
`

const STRAND_VERT = /* glsl */ `
attribute float alpha;attribute vec3 tint;
varying float vA;varying vec3 vC;
void main(){ vA=alpha;vC=tint;gl_Position = vec4(position.xy, 0., 1.); }
`
const STRAND_FRAG = /* glsl */ `
varying float vA;varying vec3 vC;
void main(){ gl_FragColor=vec4(vC,vA); }
`

/** A fixed buffer of `n` quads (strands), each rewritten in place every frame. */
function strands(
  n: number,
  colour: (i: number) => string
): {
  mesh: Mesh
  put: (i: number, x0: number, y0: number, x1: number, y1: number, w: number, a: number) => void
  flush: () => void
  size: (w: number, h: number) => void
  dispose: () => void
} {
  const pos = new Float32Array(n * 12)
  const alpha = new Float32Array(n * 4)
  const tint = new Float32Array(n * 12)
  const index = new Uint16Array(n * 6)
  for (let i = 0; i < n; i++) {
    const c = display(colour(i))
    for (let v = 0; v < 4; v++) tint.set([c.r, c.g, c.b], (i * 4 + v) * 3)
    index.set(
      [0, 1, 2, 0, 2, 3].map((k) => k + i * 4),
      i * 6
    )
  }
  const geo = new BufferGeometry()
  const pa = new BufferAttribute(pos, 3)
  const aa = new BufferAttribute(alpha, 1)
  geo.setAttribute('position', pa)
  geo.setAttribute('alpha', aa)
  geo.setAttribute('tint', new BufferAttribute(tint, 3))
  geo.setIndex(new BufferAttribute(index, 1))
  const mat = new ShaderMaterial({
    vertexShader: STRAND_VERT,
    fragmentShader: STRAND_FRAG,
    transparent: true,
    blending: AdditiveBlending,
    depthTest: false,
    depthWrite: false
  })
  const mesh = new Mesh(geo, mat)
  mesh.frustumCulled = false
  let dw = 1
  let dh = 1
  return {
    mesh,
    size: (w, h) => {
      dw = w
      dh = h
    },
    // device pixels, y down; `w` is the stroke width in device pixels
    put: (i, x0, y0, x1, y1, w, a) => {
      const dx = x1 - x0
      const dy = y1 - y0
      const k = w / 2 / (Math.hypot(dx, dy) || 1)
      const nx = -dy * k
      const ny = dx * k
      const sx = 2 / dw
      const sy = 2 / dh
      const p = i * 12
      pos[p] = (x0 + nx) * sx - 1
      pos[p + 1] = 1 - (y0 + ny) * sy
      pos[p + 3] = (x0 - nx) * sx - 1
      pos[p + 4] = 1 - (y0 - ny) * sy
      pos[p + 6] = (x1 - nx) * sx - 1
      pos[p + 7] = 1 - (y1 - ny) * sy
      pos[p + 9] = (x1 + nx) * sx - 1
      pos[p + 10] = 1 - (y1 + ny) * sy
      const q = i * 4
      alpha[q] = alpha[q + 1] = alpha[q + 2] = alpha[q + 3] = a
    },
    // once per frame, after every put
    flush: () => {
      pa.needsUpdate = true
      aa.needsUpdate = true
    },
    dispose: () => {
      geo.dispose()
      mat.dispose()
    }
  }
}

const course: SceneFactory = (ctx) => {
  const { renderer } = ctx
  let width = Math.max(1, ctx.width)
  let height = Math.max(1, ctx.height)
  const rects = TEXT_LINES.map(() => new Vector4(-1e4, -1e4, -1e4, -1e4))
  const skyU = {
    uRes: { value: new Vector2() },
    uS: { value: new Vector2() },
    uO: { value: new Vector2() },
    uR: { value: 1 },
    uSoft: { value: 12 },
    uC0: { value: display('#f4f8ff') },
    uC1: { value: display('#a9d0f7') },
    uC2: { value: display('#4f8fdc') },
    uC3: { value: display('#1c3f93') },
    uRect: { value: rects }
  }
  const warmU = {
    uRes: skyU.uRes,
    uS: skyU.uS,
    uR: { value: 1 },
    uK: { value: 0 },
    uC: { value: display('#ffc86e') }
  }
  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

  const quadGeo = new PlaneGeometry(2, 2)
  const skyMat = new ShaderMaterial({
    uniforms: skyU,
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    depthTest: false,
    depthWrite: false
  })
  // shortcut: additive warm light, not the mockup's soft-light; revisit with the canopy in Task 5
  const warmMat = new ShaderMaterial({
    uniforms: warmU,
    vertexShader: SKY_VERT,
    fragmentShader: WARM_FRAG,
    transparent: true,
    blending: AdditiveBlending,
    depthTest: false,
    depthWrite: false
  })
  const sky = new Mesh(quadGeo, skyMat)
  const warm = new Mesh(quadGeo, warmMat)
  sky.frustumCulled = warm.frustumCulled = false
  sky.renderOrder = 0
  warm.renderOrder = 3

  const beamLen = Array.from(
    { length: BEAMS },
    (_, i) => 0.4 + 0.35 * Math.abs(Math.sin(i * 12.9898))
  )
  const beamW = Array.from({ length: BEAMS }, (_, i) => 1.5 + 2.5 * Math.abs(Math.sin(i * 78.2)))
  const burstLen = Array.from(
    { length: BURST },
    (_, i) => 0.02 + 0.03 * Math.abs(Math.sin(i * 1.7))
  )
  const light = strands(BEAMS + BURST, (i) => (i < BEAMS ? '#ffd48a' : '#fffbe8'))
  const rays = strands(RAYS, () => '#ffe0a0')
  light.mesh.renderOrder = 1
  rays.mesh.renderOrder = 4
  scene.add(sky, light.mesh, warm, rays.mesh)

  // Built, not yet drawn from: Task 5 binds it to the blossoms.
  const atlas = blossomAtlas()

  const layout = (): void => {
    const ratio = renderer.getPixelRatio()
    const w = Math.round(width * ratio)
    const h = Math.round(height * ratio)
    skyU.uRes.value.set(w, h)
    skyU.uO.value.set(0.58 * w, 0.45 * h)
    skyU.uR.value = 0.85 * w
    skyU.uSoft.value = Math.max(12, 0.014 * w)
    warmU.uR.value = 0.45 * w
    light.size(w, h)
    rays.size(w, h)
  }
  layout()

  let ready = false
  const done = (): void => {
    ready = true
  }
  warmUp(renderer, [[scene, camera]]).then(done, done)

  /** `ms` is the slide clock, `s` how far along the path, `intro` the beams' fade-in. */
  const draw = (ms: number, s: number, intro: number): void => {
    if (!ready && ms < COMPILE_DEADLINE_MS) return
    ready = true
    placeRects(renderer, width, height, lineRects(), rects)
    const t = ms / 1000
    const th = pathAt(s).heading + 0.0024 * Math.sin(3.6 * t)
    const w = skyU.uRes.value.x
    const ratio = renderer.getPixelRatio()
    const F = 0.33 * w
    // the sun's (ahead, left) components along the heading and its left normal
    const c = Math.cos(th)
    const sn = Math.sin(th)
    const ahead = SUN[0] * c + SUN[1] * sn
    const left = -SUN[0] * sn + SUN[1] * c
    const sx = skyU.uO.value.x + left * F
    const sy = skyU.uO.value.y + ahead * F
    skyU.uS.value.set(sx, sy)
    const open =
      Math.min(1, 0.55 + 0.3 * Math.sin(t * 0.9 + 1.2) + 0.15 * gust(t) * Math.sin(t * 7)) * intro
    for (let i = 0; i < BEAMS; i++) {
      const a0 = (i / BEAMS) * TAU
      const a = a0 + th
      const b = beam(a0, t) * open
      const len = w * beamLen[i]
      light.put(
        i,
        sx + Math.cos(a) * w * 0.015,
        sy + Math.sin(a) * w * 0.015,
        sx + Math.cos(a) * len,
        sy + Math.sin(a) * len,
        beamW[i] * ratio,
        b < 0.03 ? 0 : b * 0.13
      )
    }
    for (let i = 0; i < BURST; i++) {
      const a = (i / BURST) * TAU + t * 0.05
      const l = w * burstLen[i]
      light.put(
        BEAMS + i,
        sx,
        sy,
        sx + Math.cos(a) * l,
        sy + Math.sin(a) * l,
        1.3 * ratio,
        (0.3 + 0.3 * Math.sin(i * 3.1 + t * 2)) * open
      )
    }
    for (let i = 0; i < RAYS; i++) {
      const a0 = (i / RAYS) * TAU + 0.07
      const b = beam(a0, t) * open
      rays.put(
        i,
        sx,
        sy,
        sx + Math.cos(a0 + th) * w * 0.7,
        sy + Math.sin(a0 + th) * w * 0.7,
        4 * ratio,
        b < 0.15 ? 0 : b * 0.05
      )
    }
    warmU.uK.value = 0.2 * intro
    light.flush()
    rays.flush()
    renderer.render(scene, camera)
  }

  let skipFrom: number | null = null
  let skipStart = 0
  let lastT = 0

  return {
    introMs: INTRO_MS,
    frame: (ms) => {
      lastT = ms
      // A skip eases the rest of the beams in rather than cutting to them.
      const base = smooth(ms / INTRO_MS)
      const intro =
        skipFrom === null
          ? base
          : skipStart + (1 - skipStart) * easeOut((ms - skipFrom) / SKIP_EASE_MS)
      draw(ms, (SPEED * ms) / 1000, intro)
    },
    still: () => draw(STILL_MS, STILL_S, 1),
    skipIntro: () => {
      if (skipFrom !== null) return
      skipFrom = lastT
      skipStart = smooth(lastT / INTRO_MS)
    },
    resize: (w, h) => {
      width = Math.max(1, w)
      height = Math.max(1, h)
      layout()
    },
    dispose: () => {
      quadGeo.dispose()
      skyMat.dispose()
      warmMat.dispose()
      light.dispose()
      rays.dispose()
      atlas.texture.dispose()
    }
  }
}

export default course
