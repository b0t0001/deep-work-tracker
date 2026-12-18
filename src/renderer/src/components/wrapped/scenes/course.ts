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
 * Draw order (`renderOrder`): 0 sky, 1 beams and the sun's burst, 2 the wood,
 * 2.4-2.5 the blossoms, depth then colour (`blossom/trees.ts`), 3 the warm light over the canopy, 4 the
 * long rays, 5 the far specks and 6 the near petals (`blossom/petals.ts`).
 *
 * Under the text the art fades out in a wide soft box round each line (`textMask()`,
 * the stage's text mask): the wood to transparent, blossoms and petals lifted toward white, and the
 * beams, rays, burst and warm gain to nothing. The sky lifts to at least
 * #8cbaef there (the user chose this faint pale patch, 12/16/2026: a solid
 * canopy otherwise shows a sky-blue hole the shape of the box). Nothing is
 * laid over text.
 *
 * The warm light is a gain, dst x (1 + k), not an additive glow: added light
 * washed the pinks toward white, while a gain warms what is there and keeps
 * its saturation - the nearest blend to the mockup's soft-light, which WebGL
 * cannot read back to do exactly. It only brightens, so ink keeps its contrast.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  CustomBlending,
  DstColorFactor,
  OneFactor,
  BufferGeometry,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3
} from 'three'
import { POOL, SPEED, beam, gust, pathAt } from '@shared/wrappedScenes/walk'
import { display } from '../contrast'
import { warmUp } from '../sceneKitA'
import type { SceneFactory, SceneContext } from '../scene'
import { TEXT_MASK_GLSL } from '../textMask'
import { blossomAtlas } from './blossom/atlas'
import { createPetals } from './blossom/petals'
import { createGrove } from './blossom/trees'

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
${TEXT_MASK_GLSL}
uniform vec3 uLift;
uniform vec2 uRes;uniform vec2 uS;uniform vec2 uO;uniform float uR;
uniform vec3 uC0;uniform vec3 uC1;uniform vec3 uC2;uniform vec3 uC3;
void main(){
  vec2 p=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);
  vec2 d=uO-uS,q=p-uS;
  float a=dot(d,d)-uR*uR,qd=dot(q,d);
  float t=clamp((qd-sqrt(max(qd*qd-a*dot(q,q),0.)))/a,0.,1.);
  vec3 c=mix(uC0,uC1,smoothstep(0.,.12,t));
  c=mix(c,uC2,smoothstep(.12,.4,t));
  // the deep blue held to the outer sky (was .4-1), so ink reads 4.5:1 across the middle
  c=mix(c,uC3,smoothstep(.6,1.3,t));
  // the faint pale patch: fills the hole the canopy leaves under the text
  c=mix(c,max(c,uLift),textMask());
  gl_FragColor=vec4(c,1.);
}
`

const WARM_FRAG = /* glsl */ `
${TEXT_MASK_GLSL}
uniform vec2 uRes;uniform vec2 uS;uniform float uR;uniform float uK;uniform vec3 uC;
void main(){
  vec2 p=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);
  float f=1.-clamp(length(p-uS)/uR,0.,1.);
  // blended as dst*(1+src): a warm gain per channel
  gl_FragColor=vec4(uC*uK*f*(1.-textMask()),0.);
}
`

const STRAND_VERT = /* glsl */ `
attribute float alpha;attribute vec3 tint;
varying float vA;varying vec3 vC;
void main(){ vA=alpha;vC=tint;gl_Position = vec4(position.xy, 0., 1.); }
`
const STRAND_FRAG = /* glsl */ `
${TEXT_MASK_GLSL}
varying float vA;varying vec3 vC;
void main(){ gl_FragColor=vec4(vC,vA*(1.-textMask())); }
`

/** A fixed buffer of `n` quads (strands), each rewritten in place every frame. */
function strands(
  n: number,
  colour: (i: number) => string,
  mask: SceneContext['textMask']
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
    uniforms: { ...mask },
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
  const skyU = {
    uRes: { value: new Vector2() },
    uS: { value: new Vector2() },
    uO: { value: new Vector2() },
    uR: { value: 1 },
    uC0: { value: display('#f4f8ff') },
    uC1: { value: display('#a9d0f7') },
    uC2: { value: display('#4f8fdc') },
    uC3: { value: display('#1c3f93') },
    uLift: { value: display('#8cbaef') },
    ...ctx.textMask
  }
  const warmU = {
    uRes: skyU.uRes,
    uS: skyU.uS,
    uR: { value: 1 },
    uK: { value: 0 },
    // soft-light's 2b-1 for #ffc86e, its negative blue dropped (a gain cannot go below 0)
    uC: { value: new Vector3(1, 0.57, 0) },
    ...ctx.textMask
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
  const warmMat = new ShaderMaterial({
    uniforms: warmU,
    vertexShader: SKY_VERT,
    fragmentShader: WARM_FRAG,
    transparent: true,
    blending: CustomBlending,
    blendSrc: DstColorFactor,
    blendDst: OneFactor,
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
  const light = strands(BEAMS + BURST, (i) => (i < BEAMS ? '#ffd48a' : '#fffbe8'), ctx.textMask)
  const rays = strands(RAYS, () => '#ffe0a0', ctx.textMask)
  light.mesh.renderOrder = 1
  rays.mesh.renderOrder = 4
  scene.add(sky, light.mesh, warm, rays.mesh)

  const atlas = blossomAtlas()
  // uploaded premultiplied, so filtering at a sprite's edge mixes in no black
  atlas.texture.premultiplyAlpha = true
  const groveU = {
    uRes: skyU.uRes,
    uO: skyU.uO,
    uS: skyU.uS,
    ...ctx.textMask,
    uF: { value: 1 },
    uT: { value: 0 },
    uA: { value: 0 },
    uGx: { value: 0 }
  }
  const grove = createGrove(atlas, groveU)
  grove.wood.renderOrder = 2
  grove.blossomDepth.renderOrder = 2.4
  grove.blossoms.renderOrder = 2.5
  scene.add(grove.wood, grove.blossomDepth, grove.blossoms)
  const petals = createPetals(atlas, { uRes: skyU.uRes, ...ctx.textMask })
  petals.specks.renderOrder = 5
  petals.near.renderOrder = 6
  scene.add(petals.specks, petals.near)
  {
    // every tree in reach of the start is written before the first frame, not four a frame
    const p = pathAt(0)
    grove.update(0, 0, p.x, p.y, p.heading, POOL)
  }

  const layout = (): void => {
    const ratio = renderer.getPixelRatio()
    const w = Math.round(width * ratio)
    const h = Math.round(height * ratio)
    skyU.uRes.value.set(w, h)
    skyU.uO.value.set(0.58 * w, 0.45 * h)
    skyU.uR.value = 0.85 * w
    groveU.uF.value = 0.33 * w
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

  const atBuf = { x: 0, y: 0, heading: 0 }
  const draw = (ms: number, s: number, intro: number, budget: number, dt: number): void => {
    if (!ready && ms < COMPILE_DEADLINE_MS) return
    ready = true
    const t = ms / 1000
    const at = pathAt(s, atBuf)
    const th = at.heading + 0.0024 * Math.sin(3.6 * t)
    const g = gust(t)
    const w = skyU.uRes.value.x
    const ratio = renderer.getPixelRatio()
    const F = 0.33 * w
    grove.update(s, t, at.x, at.y, th, budget)
    groveU.uT.value = t
    groveU.uA.value = w * 0.0022 * (1 + 2.5 * g)
    groveU.uGx.value = g * w * 0.004
    // the sun's (ahead, left) components along the heading and its left normal
    const c = Math.cos(th)
    const sn = Math.sin(th)
    const ahead = SUN[0] * c + SUN[1] * sn
    const left = -SUN[0] * sn + SUN[1] * c
    const sx = skyU.uO.value.x + left * F
    const sy = skyU.uO.value.y + ahead * F
    skyU.uS.value.set(sx, sy)
    const open =
      Math.min(1, 0.55 + 0.3 * Math.sin(t * 0.9 + 1.2) + 0.15 * g * Math.sin(t * 7)) * intro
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
    petals.update(t, dt, at.x, at.y, th, skyU.uO.value, skyU.uS.value, F, open, g)
    warmU.uK.value = 0.4 * intro
    light.flush()
    rays.flush()
    renderer.render(scene, camera)
  }

  let skipFrom: number | null = null
  let skipStart = 0
  let lastT = 0
  let prevMs = 0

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
      const dt = Math.min(0.05, Math.max(0, (ms - prevMs) / 1000))
      prevMs = ms
      draw(ms, (SPEED * ms) / 1000, intro, 4, dt)
    },
    still: () => {
      draw(STILL_MS, STILL_S, 1, POOL, 0)
    },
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
      grove.dispose()
      petals.dispose()
      quadGeo.dispose()
      skyMat.dispose()
      warmMat.dispose()
      light.dispose()
      rays.dispose()
      atlas.texture.dispose()
      atlas.canvas.width = 0
    }
  }
}

export default course
