/**
 * The longest session: a giant hourglass pouring one grain of sand per minute
 * worked, drawn as a LiDAR scan - solid glowing dots, the Constellation's
 * LiDAR look - with the sand in gold. A nod to Hourglass, the timer this app
 * replaced.
 *
 * The glass, frame and floor are scan rings; a slow scan line climbs them.
 * The sand drains from the top centre first, so the upper surface sinks into
 * a funnel, falls through the neck as a thin stream and builds a cone below.
 *
 * Draw calls: the scan 1, the sand 1.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  OneFactor,
  OneMinusSrcColorFactor,
  Points,
  ShaderMaterial,
  Vector3
} from 'three'
import { longestSession } from '@shared/wrappedScenes/longest'
import { HERO_GLOW } from '../look'
import type { SceneFactory } from '../scene'
import { FOG_GLSL, disposeAll, drift, fogUniforms, lin, stage } from '../kitB'

/** Half the glass's height. */
const H = 1.7
const POUR_MS = 8000
const FALL_MS = 650
/** Grains past this are not drawn; a 24 h session is 1,440. */
const MAX_GRAINS = 1500

/** The glass's radius at height y: two bulbs meeting at a narrow neck. */
function glassR(y: number): number {
  const s = Math.min(Math.abs(y) / H, 1)
  return 0.07 + 0.95 * Math.pow(Math.sin(Math.PI * Math.min(s, 0.94)), 0.75)
}

const LIDAR_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vFade;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  // The Constellation's scan dot: solid to a third, a sharp edge, a little light.
  float core = 1.0 - smoothstep(0.3, 0.38, r);
  float glow = exp(-r * r * 5.0) * 0.42 * (1.0 - r);
  float a = clamp(core + glow * (1.0 - core), 0.0, 1.0) * vFade;
  vec3 c = mix(vColor, vec3(1.0), 0.18 * (1.0 - smoothstep(0.0, 0.3, r)));
  gl_FragColor = vec4(c * a, a);
  #include <colorspace_fragment>
}
`

const SCAN_VERT = /* glsl */ `
attribute vec3 color;
attribute float size;
uniform float uScale;
uniform float uTime;
varying vec3 vColor;
varying float vFade;
${FOG_GLSL}
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float depth = max(0.1, -mv.z);
  // The scan line climbs the glass and starts again.
  float scan = fract(uTime * 0.00009);
  float band = exp(-pow((position.y - mix(-2.2, 2.4, scan)) * 7.0, 2.0));
  vColor = color * (0.75 + 0.9 * band);
  vFade = 1.0 - smoothstep(uFog.x, uFog.y, depth);
  gl_PointSize = clamp(size * uScale / depth, 1.5, 18.0);
  gl_Position = projectionMatrix * mv;
}
`

const SAND_VERT = /* glsl */ `
attribute vec3 aBot;
attribute float aLeave;
uniform vec3 uGold;
uniform float uScale;
uniform float uTime;
varying vec3 vColor;
varying float vFade;
${FOG_GLSL}
void main() {
  float t = uTime - aLeave * ${POUR_MS.toFixed(1)};
  vec3 p = position;
  if (t > 0.0) {
    float ph = t / ${FALL_MS.toFixed(1)};
    vec3 neck = vec3(0.0, 0.02, 0.0);
    if (ph < 0.2) {
      p = mix(position, neck, ph / 0.2);
    } else if (ph < 1.0) {
      float f = (ph - 0.2) / 0.8;
      // A thin stream that spreads only as it lands.
      p = vec3(aBot.x * smoothstep(0.7, 1.0, f), mix(0.02, aBot.y, f * f), aBot.z * smoothstep(0.7, 1.0, f));
    } else {
      p = aBot;
    }
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = max(0.1, -mv.z);
  vColor = uGold;
  vFade = 1.0 - smoothstep(uFog.x, uFog.y, depth);
  gl_PointSize = clamp(0.045 * uScale / depth, 2.0, 20.0);
  gl_Position = projectionMatrix * mv;
}
`

/** A seeded random, so the scan and the heap are the same picture every time. */
function rng(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

/** Candidate grain positions packed inside one bulb (sign: +1 top, -1 bottom). */
function bulb(sign: number, step: number, rand: () => number): Vector3[] {
  const out: Vector3[] = []
  for (let y = 0.06; y < H * 0.9; y += step) {
    const R = glassR(y) - 0.05
    for (let r = 0; r <= R; r += step) {
      const n = Math.max(1, Math.round((2 * Math.PI * r) / step))
      const off = rand() * Math.PI * 2
      for (let k = 0; k < n; k++) {
        const a = off + (k / n) * Math.PI * 2
        out.push(
          new Vector3(Math.cos(a) * r, sign * y + (rand() - 0.5) * step * 0.4, Math.sin(a) * r)
        )
      }
    }
  }
  return out
}

const scene: SceneFactory = (ctx) => {
  const st = stage(ctx)
  const longest = longestSession(ctx.rows)
  const n = Math.min(MAX_GRAINS, Math.max(1, longest?.minutes ?? 60))
  const depth = 18
  const fog = fogUniforms(depth)
  const rand = rng(7)
  const scale = { value: 1 }
  const time = { value: 0 }
  let height = ctx.height
  const setScale = (): void => {
    scale.value = (ctx.renderer.getPixelRatio() * height) / (2 * Math.tan((19 * Math.PI) / 180))
  }
  setScale()

  // The scan: glass, frame and floor as rings of dots.
  const pos: number[] = []
  const col: number[] = []
  const size: number[] = []
  const spec = ctx.palette.spectrum
  const tint = lin(spec[3 % Math.max(1, spec.length)] ?? '#5ac8ff')
  const glass = new Vector3(0.55, 0.62, 0.7).lerp(tint, 0.35)
  const frame = lin('#c9cfd8')
  const floor = lin('#6c7480')
  const push = (x: number, y: number, z: number, c: Vector3, s: number): void => {
    pos.push(x, y, z)
    col.push(c.x, c.y, c.z)
    size.push(s)
  }
  for (let y = -H * 0.94; y <= H * 0.94; y += 0.055) {
    const r = glassR(y)
    const m = Math.max(8, Math.round((2 * Math.PI * r) / 0.05))
    const off = rand()
    for (let k = 0; k < m; k++) {
      const a = ((k + off) / m) * Math.PI * 2
      push(Math.cos(a) * r, y, Math.sin(a) * r, glass, 0.02)
    }
  }
  // Plates top and bottom, and three posts.
  for (const py of [H * 0.97, -H * 0.97]) {
    for (let r = 0.1; r <= 1.32; r += 0.06) {
      const m = Math.round((2 * Math.PI * r) / 0.06)
      for (let k = 0; k < m; k++) {
        const a = (k / m) * Math.PI * 2
        push(Math.cos(a) * r, py, Math.sin(a) * r, frame, 0.024)
      }
    }
  }
  for (let p = 0; p < 3; p++) {
    const a = (p / 3) * Math.PI * 2 + 0.5
    for (let y = -H * 0.97; y <= H * 0.97; y += 0.04)
      push(Math.cos(a) * 1.22, y, Math.sin(a) * 1.22, frame, 0.026)
  }
  // The floor the scanner sees, in rings fading outwards.
  for (let r = 1.6; r < 9; r += 0.22) {
    const m = Math.round((2 * Math.PI * r) / 0.12)
    const c = floor.clone().multiplyScalar(Math.max(0.15, 1 - r / 9))
    for (let k = 0; k < m; k++) {
      const a = (k / m) * Math.PI * 2 + rand() * 0.02
      push(Math.cos(a) * r, -H * 1.02, Math.sin(a) * r, c, 0.022)
    }
  }
  const scanGeo = new BufferGeometry()
  scanGeo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  scanGeo.setAttribute('color', new BufferAttribute(new Float32Array(col), 3))
  scanGeo.setAttribute('size', new BufferAttribute(new Float32Array(size), 1))
  const blend = {
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcColorFactor
  } as const
  const scan = new Points(
    scanGeo,
    new ShaderMaterial({
      vertexShader: SCAN_VERT,
      fragmentShader: LIDAR_FRAG,
      uniforms: { ...fog, uScale: scale, uTime: time },
      ...blend
    })
  )
  scan.frustumCulled = false
  st.scene.add(scan)

  // The sand: the top pile drains from its surface centre (a funnel); the
  // bottom heap fills from its floor centre (a cone).
  const step = Math.max(0.045, 0.06 * Math.cbrt(n / 900))
  const top = bulb(1, step, rand)
    .sort((a, b) => a.y - b.y)
    .slice(0, n)
    .sort((a, b) => b.y - 0.7 * Math.hypot(b.x, b.z) - (a.y - 0.7 * Math.hypot(a.x, a.z)))
  const bottom = bulb(-1, step, rand)
    .sort((a, b) => a.y + H + 0.9 * Math.hypot(a.x, a.z) - (b.y + H + 0.9 * Math.hypot(b.x, b.z)))
    .slice(0, top.length)
  const count = Math.min(top.length, bottom.length)
  const sandGeo = new BufferGeometry()
  const tp = new Float32Array(count * 3)
  const bp = new Float32Array(count * 3)
  const leave = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    top[i].toArray(tp, i * 3)
    bottom[i].toArray(bp, i * 3)
    leave[i] = i / count
  }
  sandGeo.setAttribute('position', new BufferAttribute(tp, 3))
  sandGeo.setAttribute('aBot', new BufferAttribute(bp, 3))
  sandGeo.setAttribute('aLeave', new BufferAttribute(leave, 1))
  const sand = new Points(
    sandGeo,
    new ShaderMaterial({
      vertexShader: SAND_VERT,
      fragmentShader: LIDAR_FRAG,
      uniforms: { ...fog, uScale: scale, uTime: time, uGold: { value: lin(HERO_GLOW) } },
      ...blend
    })
  )
  sand.frustumCulled = false
  st.scene.add(sand)

  const cam = st.camera
  const target = new Vector3(0, -0.1, 0)
  const dist = 7.6
  function pose(t: number, pour: number): void {
    time.value = pour
    const d = drift(t)
    const az = 0.4 + d.orbit
    cam.position.set(Math.sin(az) * dist, 2.3 + d.bob * dist, Math.cos(az) * dist)
    cam.lookAt(target)
  }

  return {
    introMs: 0,
    frame(t) {
      pose(t, t)
      ctx.renderer.render(st.scene, cam)
    },
    still() {
      // Mid-pour: the funnel above, the stream, the cone building below.
      pose(0, POUR_MS * 0.6)
      ctx.renderer.render(st.scene, cam)
    },
    skipIntro() {
      // No intro to skip: the scene opens on its first frame.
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
