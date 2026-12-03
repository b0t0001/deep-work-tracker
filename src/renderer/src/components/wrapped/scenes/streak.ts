/**
 * The streak: one domino per day of the longest run of worked days, standing
 * in a long curving line on a dark wooden floor. A push, and the chain goes
 * down one day at a time, the camera riding beside the falling front, until
 * the last domino - the gold one - falls flat.
 *
 * Each domino's pips are that day's hours, rounded, as a double-six domino
 * shows them (top half up to six, the rest below; twelve at most), coloured
 * by the week they fell in.
 *
 * Draw calls: floor 1, shadows 1, dominoes 1.
 */
import {
  BoxGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MultiplyBlending,
  PlaneGeometry,
  ShaderMaterial,
  Vector3
} from 'three'
import { longestStreak } from '@shared/wrappedScenes/streak'
import { HERO_GOLD } from '../look'
import type { SceneFactory } from '../scene'
import { FOG_GLSL, disposeAll, drift, fogUniforms, lin, smooth, stage } from '../kitB'

const W = 0.52
const HT = 1.0
const T = 0.17
/** Spacing between dominoes along the line. */
const GAP = 0.56
/** How far a domino leans when it comes to rest on the next one. */
const LEAN = Math.asin((GAP - T) / HT)
const FALL_MS = 340
const PUSH_MS = 700
const MAX_DOMINOES = 400

const DOMINO_VERT = /* glsl */ `
attribute float aTop;
attribute float aBot;
attribute float aHero;
attribute vec3 aPip;
varying vec3 vNormal;
varying vec2 vUv;
varying float vFace;
varying float vTop;
varying float vBot;
varying float vHero;
varying vec3 vPip;
varying vec3 vWorld;
varying float vDepth;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec4 w = m * vec4(position, 1.0);
  vNormal = normalize(mat3(m) * normal);
  vUv = uv;
  vFace = step(0.5, abs(normal.z));
  vTop = aTop;
  vBot = aBot;
  vHero = aHero;
  vPip = aPip;
  vWorld = w.xyz;
  vec4 mv = viewMatrix * w;
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`

const DOMINO_FRAG = /* glsl */ `
uniform vec3 uIvory;
uniform vec3 uGold;
uniform vec3 uKey;
uniform vec3 uKeyColor;
uniform vec3 uFill;
uniform vec3 uFront;
varying vec3 vNormal;
varying vec2 vUv;
varying float vFace;
varying float vTop;
varying float vBot;
varying float vHero;
varying vec3 vPip;
varying vec3 vWorld;
varying float vDepth;
${FOG_GLSL}
float dot1(vec2 q, vec2 c) { return 1.0 - smoothstep(0.075, 0.095, length(q - c)); }
float pips(vec2 q, float n) {
  float m = 0.0;
  if (abs(n - 1.0) < 0.5 || abs(n - 3.0) < 0.5 || abs(n - 5.0) < 0.5) m = max(m, dot1(q, vec2(0.5)));
  if (n > 1.5) { m = max(m, dot1(q, vec2(0.25))); m = max(m, dot1(q, vec2(0.75))); }
  if (n > 3.5) { m = max(m, dot1(q, vec2(0.75, 0.25))); m = max(m, dot1(q, vec2(0.25, 0.75))); }
  if (n > 5.5) { m = max(m, dot1(q, vec2(0.25, 0.5))); m = max(m, dot1(q, vec2(0.75, 0.5))); }
  return m;
}
void main() {
  vec3 n = normalize(vNormal);
  vec3 body = mix(uIvory, uGold, vHero);
  // Warm low key, cool fill, and the glow of the falling front nearby.
  float key = max(dot(n, uKey), 0.0);
  float near = exp(-distance(vWorld, uFront) * 0.35);
  vec3 light = uKeyColor * key * 0.85 + uFill * (0.35 + 0.25 * n.y) + uKeyColor * near * 0.35;
  vec3 col = body * light;
  // A sheen, as on lacquer.
  vec3 v = normalize(cameraPosition - vWorld);
  col += uKeyColor * pow(max(dot(reflect(-uKey, n), v), 0.0), 30.0) * (0.25 + 0.35 * vHero);
  // Rounded-looking edges.
  float e = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
  col *= 0.7 + 0.3 * smoothstep(0.0, 0.07, e);
  if (vFace > 0.5) {
    // The dividing bar, and the day's hours as pips.
    float bar = 1.0 - smoothstep(0.008, 0.016, abs(vUv.y - 0.5));
    bar *= step(0.12, vUv.x) * step(vUv.x, 0.88);
    vec2 q = vec2(vUv.x, fract(vUv.y * 2.0));
    float p = vUv.y > 0.5 ? pips(q, vTop) : pips(q, vBot);
    vec3 ink = mix(vPip * 0.9, vec3(0.08, 0.06, 0.05), vHero);
    col = mix(col, ink * (0.4 + 0.6 * key + near * 0.3), p);
    col = mix(col, body * 0.35, bar);
  }
  gl_FragColor = vec4(haze(col, vDepth), 1.0);
  #include <colorspace_fragment>
}
`

const FLOOR_VERT = /* glsl */ `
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

const FLOOR_FRAG = /* glsl */ `
uniform vec3 uWood;
uniform vec3 uKeyColor;
uniform vec3 uFront;
varying vec3 vWorld;
varying float vDepth;
${FOG_GLSL}
float hash(float x) { return fract(sin(x * 91.3) * 43758.5453); }
void main() {
  // Planks across the line, each its own shade, with a grain running along it.
  float plank = floor(vWorld.x / 0.9);
  float seam = 1.0 - smoothstep(0.0, 0.015, abs(fract(vWorld.x / 0.9) - 0.5) - 0.485);
  float grain = 0.5 + 0.5 * sin(vWorld.z * 3.1 + sin(vWorld.z * 0.7 + plank) * 2.0 + vWorld.x * 9.0);
  vec3 col = uWood * (0.75 + 0.35 * hash(plank)) * (0.85 + 0.15 * grain);
  col *= 1.0 - 0.5 * seam;
  // The warm pool of light travelling with the falling front.
  float pool = exp(-distance(vWorld.xz, uFront.xz) * 0.28);
  col *= 0.35 + uKeyColor * pool * 1.4;
  gl_FragColor = vec4(haze(col, vDepth), 1.0);
  #include <colorspace_fragment>
}
`

const SHADOW_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
}
`

const SHADOW_FRAG = /* glsl */ `
varying vec2 vUv;
void main() {
  vec2 q = (vUv - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.35, 1.0, length(q * vec2(0.85, 1.0)))) * 0.55;
  // Multiply blending: white leaves the floor alone, darker darkens it.
  gl_FragColor = vec4(vec3(1.0 - a), 1.0);
}
`

const scene: SceneFactory = (ctx) => {
  const st = stage(ctx)
  const streak = longestStreak(ctx.rows)
  const days = (
    streak?.days ?? [
      { date: '', hours: 1 },
      { date: '', hours: 1 }
    ]
  ).slice(0, MAX_DOMINOES)
  const N = days.length
  const step = Math.min(160, Math.max(55, 5200 / N))
  const chainEnd = PUSH_MS + (N - 1) * step + FALL_MS

  // The line: forward along +z, a gentle S that widens with its length.
  const length = (N - 1) * GAP
  const swing = Math.min(4, 0.6 + length * 0.06)
  const at = (k: number): Vector3 =>
    new Vector3(swing * Math.sin((k * GAP * Math.PI * 1.3) / Math.max(4, length)), 0, k * GAP)
  const base = days.map((_, i) => at(i))
  const yaw = days.map((_, i) => {
    const a = at(i - 0.5)
    const b = at(i + 0.5)
    return Math.atan2(b.x - a.x, b.z - a.z)
  })

  const depth = 26
  const fog = fogUniforms(depth)
  const keyColor = lin('#ffc796')
  const key = new Vector3(0.75, 0.55, -0.35).normalize()
  const front = { value: base[0].clone() }

  const floor = new Mesh(
    new PlaneGeometry(400, 400),
    new ShaderMaterial({
      vertexShader: FLOOR_VERT,
      fragmentShader: FLOOR_FRAG,
      uniforms: {
        ...fog,
        uWood: { value: lin('#5b3a26') },
        uKeyColor: { value: keyColor },
        uFront: front
      }
    })
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.z = length / 2
  st.scene.add(floor)

  const shadowGeo = new PlaneGeometry(1, 1)
  shadowGeo.rotateX(-Math.PI / 2)
  const shadows = new InstancedMesh(
    shadowGeo,
    new ShaderMaterial({
      vertexShader: SHADOW_VERT,
      fragmentShader: SHADOW_FRAG,
      transparent: true,
      depthWrite: false,
      blending: MultiplyBlending,
      premultipliedAlpha: true
    }),
    N
  )
  shadows.frustumCulled = false
  st.scene.add(shadows)

  // Each domino pivots on its front bottom edge.
  const box = new BoxGeometry(W, HT, T)
  box.translate(0, HT / 2, -T / 2)
  const top = new Float32Array(N)
  const bot = new Float32Array(N)
  const hero = new Float32Array(N)
  const pip = new Float32Array(N * 3)
  const spec = ctx.palette.spectrum.length > 0 ? ctx.palette.spectrum : ['#5ac8ff']
  days.forEach((d, i) => {
    const pipsTotal = Math.min(12, Math.round(d.hours))
    top[i] = Math.min(6, Math.ceil(pipsTotal / 2))
    bot[i] = pipsTotal - top[i]
    hero[i] = i === N - 1 ? 1 : 0
    lin(spec[Math.floor(i / 7) % spec.length]).toArray(pip, i * 3)
  })
  box.setAttribute('aTop', new InstancedBufferAttribute(top, 1))
  box.setAttribute('aBot', new InstancedBufferAttribute(bot, 1))
  box.setAttribute('aHero', new InstancedBufferAttribute(hero, 1))
  box.setAttribute('aPip', new InstancedBufferAttribute(pip, 3))
  const dominoes = new InstancedMesh(
    box,
    new ShaderMaterial({
      vertexShader: DOMINO_VERT,
      fragmentShader: DOMINO_FRAG,
      uniforms: {
        ...fog,
        uIvory: { value: lin('#efe4d0') },
        uGold: { value: lin(HERO_GOLD) },
        uKey: { value: key },
        uKeyColor: { value: keyColor },
        uFill: { value: lin('#3a4458') },
        uFront: front
      }
    }),
    N
  )
  dominoes.frustumCulled = false
  st.scene.add(dominoes)

  const m = new Matrix4()
  const r = new Matrix4()
  const s = new Matrix4()
  const off = new Vector3()
  const UP = new Vector3(0, 1, 0)
  /** How far domino i has tipped at time t, in radians. */
  const tilt = (i: number, t: number): number => {
    const k = Math.min(1, Math.max(0, (t - PUSH_MS - i * step) / FALL_MS))
    // The last one has nothing to lean on and falls flat; the one before it
    // comes to rest on its back.
    const end = i === N - 1 ? Math.PI / 2 - 0.02 : i === N - 2 ? Math.acos(T / HT) : LEAN
    return end * k * k
  }
  function place(t: number): void {
    for (let i = 0; i < N; i++) {
      const th = tilt(i, t)
      m.makeRotationY(yaw[i]).multiply(r.makeRotationX(th)).setPosition(base[i])
      dominoes.setMatrixAt(i, m)
      // The footprint lengthens as the domino goes over.
      const reach = HT * Math.sin(th)
      const len = T + reach + 0.18
      off
        .set(0.06, 0.003, (reach - T) / 2 - 0.05)
        .applyAxisAngle(UP, yaw[i])
        .add(base[i])
      m.makeRotationY(yaw[i])
        .multiply(s.makeScale(W + 0.22, 1, len))
        .setPosition(off)
      shadows.setMatrixAt(i, m)
    }
    dominoes.instanceMatrix.needsUpdate = true
    shadows.instanceMatrix.needsUpdate = true
  }

  const cam = st.camera
  const look = new Vector3()
  const ride = new Vector3()
  const rest = new Vector3()
  const restLook = base[N - 1].clone().add(new Vector3(0, 0.2, 0.35))
  function pose(t: number): void {
    place(t)
    // The front: where the chain is falling, as a continuous index.
    const f = Math.min(N - 1, Math.max(0, (t - PUSH_MS) / step))
    const k = Math.floor(f)
    const p = base[k].clone().lerp(base[Math.min(N - 1, k + 1)], f - k)
    front.value.copy(p)
    const y = yaw[k]
    // Riding behind the front and a little to one side, so the line runs away
    // from the camera in one column rather than across the frame.
    ride.set(
      p.x - Math.sin(y) * 3.4 - Math.cos(y) * 0.9,
      2.1,
      p.z - Math.cos(y) * 3.4 + Math.sin(y) * 0.9
    )
    // At rest: just ahead of the last domino, looking back down the whole line.
    const yl = yaw[N - 1]
    const d = drift(Math.max(0, t - chainEnd - 1200))
    const az = yl + 0.35 + d.orbit
    rest.set(restLook.x + Math.sin(az) * 7, 3.3 + d.bob * 7, restLook.z + Math.cos(az) * 7)
    const settle = smooth((t - chainEnd + 200) / 1400)
    cam.position.lerpVectors(ride, rest, settle)
    look.lerpVectors(
      p.clone().add(new Vector3(Math.sin(y) * 1.6, 0.3, Math.cos(y) * 1.6)),
      restLook,
      settle
    )
    cam.lookAt(look)
  }

  return {
    introMs: 0,
    frame(t) {
      pose(t)
      ctx.renderer.render(st.scene, cam)
    },
    still() {
      pose(chainEnd + 3000)
      ctx.renderer.render(st.scene, cam)
    },
    skipIntro() {
      // No intro to skip: the scene opens on its first frame.
    },
    resize(width, height) {
      st.resize(width, height)
    },
    dispose() {
      disposeAll(st.scene)
    }
  }
}

export default scene
