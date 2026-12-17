/**
 * `equivalent`: the endless tesseract. A lattice of beams, each a bundle of
 * strands, carrying stacks of timer rings, dense in some regions and absent in
 * others (periodic 3D noise). The camera flies through it forever in long
 * straight runs with rare gentle turns. The lattice is periodic and wrapped
 * round the camera in the vertex shader, so nothing ever ends.
 *
 * Ported from proto/13-equivalent.html. Deterministic: the lattice and the
 * route are seeded, and the camera is stepped at a fixed 60 Hz from t = 0, so
 * the same `t` gives the same frame. Exempt from the contrast check by ruling,
 * but its light still fades to night under the text (`textMask()`).
 *
 * Draw calls: strands 1, rings 1.
 */
import {
  AdditiveBlending,
  Color,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3
} from 'three'
import type { SceneFactory } from '../scene'
import { TEXT_MASK_GLSL } from '../textMask'

const P = [20, 12, 20]
const R = 0.2
const STRANDS = 6
const SPEED = 1.6 // cells a second
const CORNER = 1.2
const LIGHT_MAX = 131
const STILL_T = 9
/**
 * How the ring density is thinned, so the flight has empty stretches as well as
 * busy ones. Below the pivot the noise is pushed further down, so middling
 * regions fall under the "no rings at all" threshold; at and above it the value
 * is untouched, so the dense corridors stay exactly as dense as they were.
 * Measured over the whole period at a 4-cell radius: the sparsest neighborhoods
 * lose 36% of their rings, the densest 9%.
 */
const SPARSE_PIVOT = 0.68
const SPARSE_GAIN = 2.2

const common = /* glsl */ `
  uniform float uTime, uLight; uniform vec3 uP, uOrange, uYellow;
  float arcP(float kind, float p0, float rate) { return kind > 1.5 ? 0.1 : fract(p0 - uTime * rate); }
  float litAmt(float order) { return clamp((uLight - order) / 4.0, 0.0, 1.0); }
  vec3 wrapNode(vec3 n) { return n - uP * floor((n - cameraPosition) / uP + 0.5); }
  float wrapFade(vec3 p) { vec3 d = abs(p - cameraPosition) - (uP * 0.5 - 0.6); vec3 f = smoothstep(vec3(0.0), uP * 0.25, -d); return f.x * f.y * f.z; }
`

const FIBRE_VERT =
  common +
  /* glsl */ `
  uniform vec2 uRes; uniform float uPx;
  attribute vec3 iN, iA, iB; attribute vec4 iD, iE;
  varying float vAcross, vAlong, vSeed, vFade; varying vec3 vCol;
  void main() {
    vec3 node = wrapNode(iN);
    vec3 wa = node + iA, wb = node + iB;
    vec4 va = viewMatrix * vec4(wa, 1.0), vb = viewMatrix * vec4(wb, 1.0);
    float nz = -0.04;
    if (va.z > nz && vb.z > nz) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    float ta = 0.0, tb = 1.0;
    if (va.z > nz) { ta = (va.z - nz) / (va.z - vb.z); va = mix(va, vb, ta); }
    if (vb.z > nz) { tb = (va.z - nz) / (va.z - vb.z); vb = mix(va, vb, tb); }
    vec4 ca = projectionMatrix * va, cb = projectionMatrix * vb;
    vec2 sa = ca.xy / ca.w * uRes * 0.5, sb = cb.xy / cb.w * uRes * 0.5;
    vec2 d = sb - sa; float L = length(d); d = L > 1e-4 ? d / L : vec2(1.0, 0.0);
    vec2 nrm = vec2(-d.y, d.x);
    vec4 c = mix(ca, cb, position.x);
    c.xy += nrm * position.y * 3.2 * uPx * 2.0 / uRes * c.w;
    gl_Position = c;
    vAcross = position.y * 3.2; vAlong = mix(ta, tb, position.x); vSeed = iE.z; vFade = iE.w;

    float theta = iD.x, order = iD.y, seed = iD.z, kind = iD.w;
    float p = arcP(kind, iE.x, iE.y);
    float inArc = smoothstep(0.004, -0.004, theta - p);
    float head = exp(-pow((p - theta) * 28.0, 2.0)) + exp(-pow((p - theta - 1.0) * 28.0, 2.0));
    vec3 orange = uOrange, yellow = uYellow;
    vec3 col = mix(orange, yellow, seed);
    float I;
    if (kind < 0.5) { I = 0.13; col = mix(orange * 0.5, orange, 0.45); }
    else if (kind < 1.5) {
      float l = litAmt(order), flash = l * (1.0 - l) * 4.0;
      I = iE.w * (l * (0.08 + 0.6 * inArc + 1.6 * head) + flash * 0.9 * inArc);
      col = mix(col, vec3(1.0, 0.95, 0.85), clamp(head * 0.8 + flash * 0.4, 0.0, 1.0));
    } else {
      float k = clamp(uLight - 130.0, 0.0, 1.0);
      float ember = 0.75 + 0.5 * sin(uTime * 2.1);
      float fl = ember * (0.8 + 0.2 * sin(uTime * 7.3 + seed * 9.0) * sin(uTime * 3.1));
      I = k * fl * (0.3 + 1.6 * inArc + 2.0 * head);
      col = mix(orange * vec3(1.0, 0.7, 0.5), orange, 0.4);
    }
    float depth = -mix(va.z, vb.z, position.x);
    I *= wrapFade(mix(wa, wb, position.x)) * exp(-depth * 0.16) * smoothstep(0.35, 1.6, depth);
    vCol = col * I;
  }`

const FIBRE_FRAG =
  common +
  /* glsl */ `
  ${TEXT_MASK_GLSL}
  varying float vAcross, vAlong, vSeed, vFade; varying vec3 vCol;
  void main() {
    float a = vAcross;
    float prof = exp(-a * a * 1.6) + 0.18 * exp(-a * a * 0.25);
    // a ring's strands fade both ways; bare beam strands (gain 0) meet end to end, so no seam planes
    float ends = vFade > 0.0 ? smoothstep(0.0, 0.5, vAlong) * smoothstep(1.0, 0.5, vAlong) : 1.0;
    float s = 0.62 + 0.25 * sin(vAlong * 23.0 + vSeed * 40.0 - uTime * 0.9) + 0.13 * sin(vAlong * 71.0 + vSeed * 90.0 + uTime * 0.4);
    gl_FragColor = vec4(vCol * prof * ends * s * (1.0 - textMask()), 1.0);
  }`

const RING_VERT =
  common +
  /* glsl */ `
  attribute vec3 iN, iO; attribute vec4 iD, iE;
  varying vec2 vUv; varying float vI, vP, vKind, vFlash;
  void main() {
    float kind = iD.y, ax = iE.x;
    float sc = kind > 1.5 ? 4.0 : 1.5;
    vec2 q = position.xy * ${R.toFixed(3)} * sc;
    vec3 off = ax > 1.5 ? vec3(q, 0.0) : ax > 0.5 ? vec3(q.x, 0.0, q.y) : vec3(0.0, q.y, q.x);
    vec3 wp = wrapNode(iN) + iO;
    vec4 v = viewMatrix * vec4(wp + off, 1.0);
    gl_Position = projectionMatrix * v;
    vUv = position.xy * sc;
    vKind = kind; vP = arcP(kind, iD.z, iD.w);
    float l = kind < 0.5 ? 0.0 : kind < 1.5 ? litAmt(iD.x) : clamp(uLight - 130.0, 0.0, 1.0);
    vFlash = l * (1.0 - l) * 4.0;
    float cz = -(viewMatrix * vec4(wp, 1.0)).z;
    vI = (kind < 0.5 ? 0.09 : l * iE.y) * wrapFade(wp) * exp(-max(cz, 0.0) * 0.16) * smoothstep(0.35, 1.6, cz);
  }`

const RING_FRAG =
  common +
  /* glsl */ `
  ${TEXT_MASK_GLSL}
  varying vec2 vUv; varying float vI, vP, vKind, vFlash;
  void main() {
    float r = length(vUv);
    float w = max(0.035, fwidth(r) * 1.2);
    float band = exp(-pow((r - 1.0) / w, 2.0));
    float halo = exp(-pow((r - 1.0) / 0.22, 2.0));
    float th = fract(atan(vUv.x, vUv.y) / 6.2831853);
    float inArc = smoothstep(0.004, -0.004, th - vP);
    float dh = min(abs(th - vP), 1.0 - abs(th - vP));
    float head = exp(-pow(dh * 6.2831853 / 0.09, 2.0)) * exp(-pow((r - 1.0) / 0.09, 2.0));
    vec3 orange = uOrange, yellow = uYellow;
    vec3 c;
    if (vKind < 0.5) c = orange * 0.5 * band * 0.9;
    else {
      float fl = vKind > 1.5 ? (0.75 + 0.5 * sin(uTime * 2.1)) * (0.85 + 0.15 * sin(uTime * 7.3) * sin(uTime * 2.3)) : 1.0;
      c = (yellow * band * (0.15 + 1.4 * inArc) + orange * halo * 0.35 * inArc) * fl
        + vec3(1.0, 0.97, 0.9) * head * 2.2 * fl
        + (vKind > 1.5 ? orange * vec3(1.0, 0.7, 0.5) * (exp(-r * r / 3.0) * 0.9 + exp(-pow((r - 1.0) / 0.35, 2.0)) * 0.9) * fl : vec3(0.0))
        + orange * vFlash * 0.5 * exp(-r * r);
    }
    gl_FragColor = vec4(c * vI * (1.0 - textMask()), 1.0);
  }`

// The shaders write straight to the screen, so they want the hex as typed, not linearized.
const raw = (hex: string): Color => new Color(hex).convertLinearToSRGB()
const ease = (t: number): number => t * t * (3 - 2 * t)

const createScene: SceneFactory = (ctx) => {
  const { renderer, palette } = ctx
  const rng = (() => {
    let s = 11
    return () => (s = (s * 16807) % 2147483647) / 2147483647
  })()

  // periodic value noise: random values on a coarse grid that tiles the period
  const G = [5, 3, 5]
  const gv = Array.from({ length: G[0] * G[1] * G[2] }, rng)
  const gval = (i: number, j: number, k: number): number =>
    gv[((i % G[0]) * G[1] + (j % G[1])) * G[2] + (k % G[2])]
  const CORNERS = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [1, 1, 0],
    [0, 0, 1],
    [1, 0, 1],
    [0, 1, 1],
    [1, 1, 1]
  ]
  function noise(x: number, y: number, z: number): number {
    const fx = (x / P[0]) * G[0]
    const fy = (y / P[1]) * G[1]
    const fz = (z / P[2]) * G[2]
    const i = Math.floor(fx)
    const j = Math.floor(fy)
    const k = Math.floor(fz)
    const u = ease(fx - i)
    const v = ease(fy - j)
    const w = ease(fz - k)
    let r = 0
    for (const [a, b, c] of CORNERS)
      r += (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w) * gval(i + a, j + b, k + c)
    return r
  }

  const fN: number[] = []
  const fA: number[] = []
  const fB: number[] = []
  const fD: number[] = []
  const fE: number[] = []
  const rN: number[] = []
  const rO: number[] = []
  const rD: number[] = []
  const rE: number[] = []
  type V3 = [number, number, number]
  const fibre = (
    n: V3,
    a: V3,
    b: V3,
    theta: number,
    order: number,
    kind: number,
    p0: number,
    rate: number,
    gain: number
  ): void => {
    fN.push(...n)
    fA.push(...a)
    fB.push(...b)
    fD.push(theta, order, rng(), kind)
    fE.push(p0, rate, rng(), gain)
  }
  // (u, v) across the ring, w along its beam
  const axisVec = (ax: number, u: number, v: number, w: number): V3 =>
    ax === 2 ? [u, v, w] : ax === 0 ? [w, v, u] : [u, w, v]
  for (let x = 0; x < P[0]; x++)
    for (let y = 0; y < P[1]; y++)
      for (let z = 0; z < P[2]; z++) {
        const n: V3 = [x, y, z]
        for (let ax = 0; ax < 3; ax++) {
          for (let i = 0; i < 4; i++) {
            const ang = rng() * Math.PI * 2
            const rr = R * (0.8 + rng() * 0.5)
            const u = Math.sin(ang) * rr
            const v = Math.cos(ang) * rr
            fibre(n, axisVec(ax, u, v, 0.5), axisVec(ax, u, v, -0.5), 0, -1, 0, 0, 0, 0)
          }
          const nz = noise(x + ax * 0.37, y + ax * 0.21, z + ax * 0.53)
          const d =
            (nz < SPARSE_PIVOT ? SPARSE_PIVOT - (SPARSE_PIVOT - nz) * SPARSE_GAIN : nz) * 0.8 +
            rng() * 0.2
          const perCell =
            d < 0.5
              ? 0
              : d < 0.62
                ? rng() < 0.35
                  ? 1
                  : 0
                : Math.round(1 + ((d - 0.62) / 0.38) * 5)
          for (let k = 0; k < perCell; k++) {
            const w = (k + 0.2 + rng() * 0.6) / perCell - 0.5
            const p0 = rng()
            const rate = 1 / (25 + rng() * 70)
            const gain = 0.3 + rng() ** 2 * 0.7
            const order = rng() * 127
            rN.push(...n)
            rO.push(...axisVec(ax, 0, 0, w))
            rD.push(order, 1, p0, rate)
            rE.push(ax, gain, 0, 0)
            for (let i = 0; i < STRANDS; i++) {
              const th = rng() * p0
              const ang = th * Math.PI * 2
              const rr = R * (0.94 + rng() * 0.12)
              const u = Math.sin(ang) * rr
              const v = Math.cos(ang) * rr
              const len = 0.3 + rng() * 0.9
              fibre(
                n,
                axisVec(ax, u, v, w + len),
                axisVec(ax, u, v, w - len),
                th,
                order,
                1,
                p0,
                rate,
                gain
              )
            }
          }
        }
      }

  const dpr = renderer.getPixelRatio()
  const U = {
    uTime: { value: 0 },
    uLight: { value: 0 },
    uP: { value: new Vector3(...P) },
    uOrange: { value: raw(palette.hues.orange) },
    uYellow: { value: raw(palette.hues.yellow) },
    uRes: { value: new Vector2(ctx.width * dpr, ctx.height * dpr) },
    uPx: { value: dpr },
    ...ctx.textMask
  }
  const scene = new Scene()
  const camera = new PerspectiveCamera(58, ctx.width / ctx.height, 0.03, 60)

  const fibreGeo = new InstancedBufferGeometry()
  fibreGeo.setAttribute(
    'position',
    new Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3)
  )
  fibreGeo.setIndex([0, 1, 2, 0, 2, 3])
  for (const [k, a, n] of [
    ['iN', fN, 3],
    ['iA', fA, 3],
    ['iB', fB, 3],
    ['iD', fD, 4],
    ['iE', fE, 4]
  ] as const)
    fibreGeo.setAttribute(k, new InstancedBufferAttribute(new Float32Array(a), n))
  fibreGeo.instanceCount = fN.length / 3
  const fibreMat = new ShaderMaterial({
    uniforms: U,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: FIBRE_VERT,
    fragmentShader: FIBRE_FRAG
  })
  scene.add(Object.assign(new Mesh(fibreGeo, fibreMat), { frustumCulled: false }))

  const ringGeo = new InstancedBufferGeometry()
  ringGeo.setAttribute(
    'position',
    new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)
  )
  ringGeo.setIndex([0, 1, 2, 0, 2, 3])
  for (const [k, a, n] of [
    ['iN', rN, 3],
    ['iO', rO, 3],
    ['iD', rD, 4],
    ['iE', rE, 4]
  ] as const)
    ringGeo.setAttribute(k, new InstancedBufferAttribute(new Float32Array(a), n))
  ringGeo.instanceCount = rN.length / 3
  const ringMat = new ShaderMaterial({
    uniforms: U,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: RING_VERT,
    fragmentShader: RING_FRAG
  })
  scene.add(Object.assign(new Mesh(ringGeo, ringMat), { frustumCulled: false }))

  // ---- the flight: lazy, deterministic, never ends -------------------------------------------
  const pathRng = (() => {
    let s = 5
    return () => (s = (s * 48271) % 2147483647) / 2147483647
  })()
  const pts = [new Vector3(0.5, 0.5, 4.5), new Vector3(0.5, 0.5, -8.5)]
  let axis = 2
  function grow(): void {
    const last = pts[pts.length - 1]
    const opts = [0, 1, 2].filter((a) => a !== axis)
    axis =
      opts.includes(1) && pathRng() < 0.7
        ? (opts.find((a) => a !== 1) as number)
        : opts[Math.floor(pathRng() * opts.length)]
    const sign = pathRng() < 0.5 ? -1 : 1
    const n = axis === 1 ? 3 + Math.floor(pathRng() * 4) : 8 + Math.floor(pathRng() * 8)
    const p = last.clone()
    p.setComponent(axis, p.getComponent(axis) + sign * n)
    pts.push(p)
  }
  const cum = [0]
  const ensure = (s: number): void => {
    while (cum.length < pts.length || cum[cum.length - 1] < s + 20) {
      if (cum.length >= pts.length) grow()
      const i = cum.length
      cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]))
    }
  }
  let seg = 1
  const tmpA = new Vector3()
  const tmpB = new Vector3()
  const bez = (p0: Vector3, p1: Vector3, p2: Vector3, t: number, out: Vector3): Vector3 =>
    out
      .set(0, 0, 0)
      .addScaledVector(p0, (1 - t) ** 2)
      .addScaledVector(p1, 2 * (1 - t) * t)
      .addScaledVector(p2, t * t)
  // Straight runs; within CORNER of a junction the path eases round a quadratic Bezier.
  function at(s: number, out: Vector3): Vector3 {
    ensure(s + CORNER)
    while (seg > 1 && cum[seg - 1] > s) seg--
    while (cum[seg] < s) seg++
    const i = seg
    const a = pts[i - 1]
    const b = pts[i]
    const toEnd = cum[i] - s
    const fromStart = s - cum[i - 1]
    if (toEnd < CORNER && i + 1 < pts.length) {
      const c = pts[i + 1]
      const t = (CORNER - toEnd) / (2 * CORNER)
      const p0 = tmpA.copy(b).lerp(a, CORNER / a.distanceTo(b))
      const p2 = tmpB.copy(b).lerp(c, CORNER / b.distanceTo(c))
      return bez(p0, b, p2, t, out)
    }
    if (fromStart < CORNER && i > 1) {
      const z = pts[i - 2]
      const t = 0.5 + fromStart / (2 * CORNER)
      const p0 = tmpA.copy(a).lerp(z, CORNER / z.distanceTo(a))
      const p2 = tmpB.copy(a).lerp(b, CORNER / a.distanceTo(b))
      return bez(p0, a, p2, t, out)
    }
    return out.copy(a).lerp(b, fromStart / (cum[i] - cum[i - 1]))
  }
  const st = { t: 0, d: new Vector3(0, 0, -1), up: new Vector3(0, 1, 0) }
  const pos = new Vector3()
  const ahead = new Vector3()
  const want = new Vector3()
  function step(t: number, dt: number): void {
    at(SPEED * t, pos)
    at(SPEED * t + 1.6, ahead)
    want.subVectors(ahead, pos).normalize()
    st.d.lerp(want, Math.min(1, dt * 3)).normalize()
    st.up.addScaledVector(st.d, -st.up.dot(st.d)).normalize()
  }
  function place(t: number): void {
    if (t < st.t) {
      st.t = 0
      st.d.set(0, 0, -1)
      st.up.set(0, 1, 0)
      seg = 1
    }
    const dt = 1 / 60
    while (st.t + dt <= t) {
      st.t += dt
      step(st.t, dt)
    }
    at(SPEED * t, camera.position)
    const roll = Math.sin(t * 0.21) * 0.16 + Math.sin(t * 0.083) * 0.08
    camera.up.copy(st.up).applyAxisAngle(st.d, roll)
    camera.lookAt(ahead.copy(camera.position).add(st.d))
  }

  let skipped = false
  function draw(t: number, light: number): void {
    U.uTime.value = t + 30 // countdowns already running when we arrive
    U.uLight.value = light
    place(t)
    renderer.render(scene, camera)
  }

  return {
    introMs: 0,
    frame(ms) {
      const t = ms / 1000
      draw(t, skipped ? LIGHT_MAX : LIGHT_MAX * ease(Math.min(1, Math.max(0, (t - 0.1) / 2.6))))
    },
    still() {
      draw(STILL_T, LIGHT_MAX)
    },
    resize(w, h) {
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      const px = renderer.getPixelRatio()
      U.uRes.value.set(w * px, h * px)
      U.uPx.value = px
    },
    skipIntro() {
      skipped = true
    },
    dispose() {
      fibreGeo.dispose()
      ringGeo.dispose()
      fibreMat.dispose()
      ringMat.dispose()
    }
  }
}

export default createScene
