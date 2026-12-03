/**
 * The biggest day: a 24-hour dial lying on a ledge in space, each of that
 * day's sessions a neon arc rising off it at its clock hour and as long as it
 * ran. The longest is gold. As the arcs rise the dial softens and droops over
 * the ledge's edge - Dali's *The Persistence of Memory*, a day of deep work
 * being the one where time goes soft.
 *
 * Midnight hangs over the edge, so the hours a day of work usually spans lie
 * flat. A day with any imported or manual session has no clock to stand on:
 * its arcs are laid end to end from noon's side, and the dial carries no
 * hour marks, so nothing on screen claims a time.
 *
 * Draw calls: sky 1, ledge 1, dial 1, arcs 1, arc glow 1.
 */
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Curve,
  DoubleSide,
  Mesh,
  RingGeometry,
  ShaderMaterial,
  TubeGeometry,
  Vector3
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { bigDay } from '@shared/wrappedScenes/bigday'
import { HERO_GLOW } from '../look'
import type { SceneFactory } from '../scene'
import { FOG_GLSL, disposeAll, drift, fogUniforms, lin, skyDome, smooth, stage } from '../kitB'

/** Where the ledge ends, on the dial's own radius-1 plane (+z is towards you). */
const EDGE = 0.12
const MELT_MS = 3200
const ORBIT_MS = 4200
const RISE_MS = 1300

/** The drape, shared by the dial and the arcs so the arcs stay rooted on it. */
const DRAPE_GLSL = /* glsl */ `
uniform float uMelt;
vec3 drape(vec2 q) {
  vec3 p = vec3(q.x, 0.0, q.y);
  float d = q.y - ${EDGE.toFixed(2)};
  if (d > 0.0) {
    float rb = 0.16;
    float th = d / rb;
    vec3 bent = th < 1.5708
      ? vec3(q.x, -rb * (1.0 - cos(th)), ${EDGE.toFixed(2)} + rb * sin(th))
      : vec3(q.x, -rb - (d - rb * 1.5708), ${EDGE.toFixed(2)} + rb);
    // The drip: the middle of the hanging part sags further than its sides.
    bent.y -= d * d * 0.9 * exp(-q.x * q.x * 2.2);
    bent.z += d * 0.08 * sin(q.x * 3.0);
    p = mix(p, bent, uMelt);
  }
  // The part on the ledge goes soft too: a slow rumple.
  // Upward only: a dip below the ledge's top would vanish into it.
  p.y += 0.006 + uMelt * 0.035 * (0.5 + 0.5 * sin(q.x * 4.0 + q.y * 2.5)) * smoothstep(${EDGE.toFixed(2)}, -0.6, q.y);
  return p;
}
`

const DIAL_VERT = /* glsl */ `
${DRAPE_GLSL}
varying vec2 vQ;
varying vec3 vWorld;
varying float vDepth;
void main() {
  vQ = position.xy;
  vec4 w = modelMatrix * vec4(drape(position.xy), 1.0);
  vWorld = w.xyz;
  vec4 mv = viewMatrix * w;
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`

const DIAL_FRAG = /* glsl */ `
uniform vec3 uFace;
uniform vec3 uRim;
uniform vec3 uTick;
uniform vec3 uKey;
uniform float uTimed;
varying vec2 vQ;
varying vec3 vWorld;
varying float vDepth;
${FOG_GLSL}
void main() {
  // Faces the camera on either side, which is all the shading needs.
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  float key = 0.3 + 0.7 * max(dot(n, uKey), 0.0);
  float r = length(vQ);
  float a = atan(vQ.x, vQ.y);
  vec3 col = uFace * key;
  // A sheen, so it reads as enamel rather than paper.
  col += vec3(0.35) * pow(max(dot(reflect(-uKey, n), vec3(0.0, 0.6, 0.8)), 0.0), 24.0) * 0.3;
  // The case: a brighter band and a thin inner line.
  col = mix(col, uRim * key * 1.2, smoothstep(0.9, 0.93, r));
  col = mix(col, uRim * 0.8, (1.0 - smoothstep(0.0, 0.006, abs(r - 0.86))) * 0.8);
  // Hour marks, only when the day has real clock times.
  float hour = a / 6.2831853 * 24.0;
  // Distance from the nearest hour line, along the face.
  float along = abs(fract(hour + 0.5) - 0.5) * 0.2618 * r;
  float major = step(abs(fract(hour / 6.0 + 0.5) - 0.5), 0.01);
  float len = mix(0.05, 0.12, major);
  float tick = (1.0 - smoothstep(0.004, 0.008 + 0.004 * major, along))
    * step(0.86 - len, r) * step(r, 0.85);
  col = mix(col, uTick, tick * uTimed);
  gl_FragColor = vec4(haze(col, vDepth), 1.0);
  #include <colorspace_fragment>
}
`

const ARC_VERT = /* glsl */ `
${DRAPE_GLSL}
attribute vec3 color;
attribute float aU;
attribute float aStart;
uniform float uTime;
uniform float uWiden;
varying vec3 vColor;
varying float vU;
varying float vShow;
varying float vRun;
varying float vEdge;
varying float vDepth;
void main() {
  // The tube is built on the flat dial; its height is added after the drape.
  vec3 p = drape(position.xz) + vec3(0.0, position.y, 0.0) + normal * uWiden;
  vec4 w = modelMatrix * vec4(p, 1.0);
  vec4 mv = viewMatrix * w;
  vColor = color;
  vU = aU;
  // Each arc rises from its start to its end, one after another.
  vShow = clamp((uTime - aStart) / ${RISE_MS.toFixed(1)}, 0.0, 1.0);
  // A spark of light runs along every risen arc.
  vRun = exp(-pow((aU - fract(uTime * 0.00018 + aStart * 0.0007)) * 14.0, 2.0)) * vShow;
  vEdge = abs(dot(normalize(mat3(viewMatrix) * normal), normalize(-mv.xyz)));
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`

const ARC_FRAG = /* glsl */ `
uniform float uHalo;
varying vec3 vColor;
varying float vU;
varying float vShow;
varying float vRun;
varying float vEdge;
varying float vDepth;
${FOG_GLSL}
void main() {
  if (vU > vShow * 1.0001) discard;
  vec3 c = vColor * (1.0 + vRun * 0.8);
  if (uHalo > 0.5) {
    float a = pow(vEdge, 2.5) * 0.35;
    gl_FragColor = vec4(haze(c, vDepth) * a, 1.0);
  } else {
    // Neon: a white-hot core inside the colour.
    c = mix(c, vec3(1.0), pow(vEdge, 4.0) * 0.45);
    gl_FragColor = vec4(haze(c, vDepth), 1.0);
  }
  #include <colorspace_fragment>
}
`

const LEDGE_VERT = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
varying float vDepth;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vec4 mv = viewMatrix * w;
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`

const LEDGE_FRAG = /* glsl */ `
uniform vec3 uStone;
uniform vec3 uKey;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vDepth;
${FOG_GLSL}
void main() {
  float key = 0.18 + 0.82 * max(dot(normalize(vNormal), uKey), 0.0);
  // Fades to nothing behind and below, so the ledge floats.
  float fade = smoothstep(-2.4, -0.6, vWorld.z) * smoothstep(-0.8, -0.05, vWorld.y);
  gl_FragColor = vec4(haze(uStone * key * (0.35 + 0.65 * fade), vDepth), 1.0);
  #include <colorspace_fragment>
}
`

/** A bridge over the dial from one angle to another, lifted at its middle. */
class ArcCurve extends Curve<Vector3> {
  constructor(
    private a0: number,
    private a1: number,
    private r: number,
    private lift: number
  ) {
    super()
  }
  getPoint(u: number, out = new Vector3()): Vector3 {
    const a = this.a0 + (this.a1 - this.a0) * u
    const y = this.lift * Math.pow(Math.sin(Math.PI * u), 0.75) + 0.012
    return out.set(Math.sin(a) * this.r, y, Math.cos(a) * this.r)
  }
}

const scene: SceneFactory = (ctx) => {
  const st = stage(ctx)
  const day = bigDay(ctx.rows)
  const timed = day?.timed ?? false
  const arcs = day?.arcs ?? []
  const longest = arcs.reduce((m, a) => Math.max(m, a.lengthMin), 1)
  const depth = 14
  const fog = fogUniforms(depth)
  const key = new Vector3(-0.5, 0.8, 0.45).normalize()
  st.scene.add(skyDome(depth * 2, lin('#1a2234')))

  const ledge = new Mesh(
    new BoxGeometry(3.6, 0.7, EDGE + 2.2),
    new ShaderMaterial({
      vertexShader: LEDGE_VERT,
      fragmentShader: LEDGE_FRAG,
      uniforms: { ...fog, uStone: { value: lin('#4a3f37') }, uKey: { value: key } }
    })
  )
  ledge.position.set(0, -0.36, (EDGE - 2.2) / 2)
  st.scene.add(ledge)

  const melt = { value: 0 }
  const dialGeo = new RingGeometry(0.0001, 1, 160, 40)
  const dial = new Mesh(
    dialGeo,
    new ShaderMaterial({
      vertexShader: DIAL_VERT,
      fragmentShader: DIAL_FRAG,
      uniforms: {
        ...fog,
        uMelt: melt,
        uFace: { value: lin('#71849c') },
        uRim: { value: lin('#c3ccd8') },
        uTick: { value: lin('#1c2430') },
        uKey: { value: key },
        uTimed: { value: timed ? 1 : 0 }
      },
      side: DoubleSide
    })
  )
  dial.frustumCulled = false
  st.scene.add(dial)

  // Arcs: one tube each, merged into one buffer, coloured from the spectrum
  // with the longest in gold. Timed: at the clock. Untimed: from noon onwards.
  const spec = ctx.palette.spectrum.length > 0 ? ctx.palette.spectrum : ['#5ac8ff']
  const tubes: BufferGeometry[] = []
  // Untimed, the chain is centred on noon, the side of the dial that lies flat.
  const chainStart = 720 - arcs.reduce((s, a) => s + a.lengthMin, 0) / 2
  arcs.forEach((arc, i) => {
    const start = timed ? arc.startMin : arc.startMin + chainStart
    const a0 = (start / 1440) * Math.PI * 2
    const a1 = ((start + Math.max(arc.lengthMin, 6)) / 1440) * Math.PI * 2
    const r = 0.74 - (i % 3) * 0.07
    const lift = 0.18 + 0.85 * (arc.lengthMin / longest)
    const segs = Math.max(24, Math.round((a1 - a0) * 40))
    const g = new TubeGeometry(
      new ArcCurve(a0, a1, r, lift),
      segs,
      i === day?.hero ? 0.026 : 0.018,
      8,
      false
    )
    const n = g.getAttribute('position').count
    const c = lin(i === day?.hero ? HERO_GLOW : spec[i % spec.length])
    const color = new Float32Array(n * 3)
    const u = new Float32Array(n)
    const startAt = new Float32Array(n).fill(500 + i * (2400 / Math.max(1, arcs.length)))
    const uv = g.getAttribute('uv')
    for (let k = 0; k < n; k++) {
      color.set([c.x, c.y, c.z], k * 3)
      u[k] = uv.getX(k)
    }
    g.setAttribute('color', new BufferAttribute(color, 3))
    g.setAttribute('aU', new BufferAttribute(u, 1))
    g.setAttribute('aStart', new BufferAttribute(startAt, 1))
    tubes.push(g)
  })
  const time = { value: 0 }
  if (tubes.length > 0) {
    const merged = mergeGeometries(tubes)
    for (const g of tubes) g.dispose()
    const make = (halo: boolean): ShaderMaterial =>
      new ShaderMaterial({
        vertexShader: ARC_VERT,
        fragmentShader: ARC_FRAG,
        uniforms: {
          ...fog,
          uMelt: melt,
          uTime: time,
          uWiden: { value: halo ? 0.045 : 0 },
          uHalo: { value: halo ? 1 : 0 }
        },
        ...(halo ? { transparent: true, depthWrite: false, blending: AdditiveBlending } : {})
      })
    const core = new Mesh(merged, make(false))
    // The halo is the same tubes pushed out along their normals.
    const halo = new Mesh(merged, make(true))
    core.frustumCulled = false
    halo.frustumCulled = false
    st.scene.add(core, halo)
  }

  const cam = st.camera
  const target = new Vector3(0, 0.12, 0.15)
  let offset = 0
  let last = 0
  function pose(t: number): void {
    melt.value = smooth(t / MELT_MS)
    time.value = t
    // An opening orbit round the dial, then the house drift.
    const sweep = -0.85 + 1.25 * smooth(t / ORBIT_MS)
    const d = drift(Math.max(0, t - ORBIT_MS))
    const az = sweep + d.orbit
    const dist = 6.4 - 0.6 * smooth(t / ORBIT_MS)
    cam.position.set(Math.sin(az) * dist, 2.5 + d.bob * dist, Math.cos(az) * dist)
    cam.lookAt(target)
  }

  return {
    introMs: 0,
    frame(t) {
      last = t
      pose(t + offset)
      ctx.renderer.render(st.scene, cam)
    },
    still() {
      pose(ORBIT_MS + 3600)
      ctx.renderer.render(st.scene, cam)
    },
    skipIntro() {
      offset = Math.max(offset, ORBIT_MS - last)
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
