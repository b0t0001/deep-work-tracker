/**
 * Components: a gearbox assembling itself part by part, seen as a LiDAR scan -
 * solid glowing dots, the constellation's LiDAR look - with a scan line sweeping
 * across it and lighting each dot as it passes. Once assembled, the gears turn.
 *
 * The year's components decide how much of the machine there is: one part per
 * component while it fits, up to the whole gearbox (`markPlan`). One `Points`
 * draw for the machine and the floor; the flight in, the spin and the scan are
 * all in the vertex shader.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  NormalBlending,
  Points,
  ShaderMaterial
} from 'three'
import { markPlan, unitOutput } from '@shared/wrappedScenes/output'
import type { SceneFactory } from '../scene'
import { HERO_GOLD } from '../look'
import { aimStretched, hashSeed, openX, rng, stage } from '../sceneKitA'

/** Seconds between one part arriving and the next. */
const STAGGER = 0.32
const FLY_S = 1.1
const SCAN_PERIOD = 3.4
const SCAN_SPAN = 12

const VERT = `
attribute vec3 color;
/** x = part order, y = spin rate (0 for parts that do not turn), z = spin centre x, w = spin centre y */
attribute vec4 part;
attribute vec3 away;
uniform float uTime;
uniform float uScale;
uniform float uPixelRatio;
uniform float uParts;
varying vec3 vColor;
varying float vAlpha;
varying float vHot;
void main() {
  float arrive = part.x * ${STAGGER.toFixed(2)} + 0.25;
  float k = clamp((uTime - arrive) / ${FLY_S.toFixed(2)}, 0.0, 1.0);
  float ease = 1.0 - pow(1.0 - k, 3.0);
  vec3 p = position;
  // Gears turn once the machine is whole, so they never spin in mid-air.
  float whole = smoothstep(0.0, 1.0, uTime - (uParts * ${STAGGER.toFixed(2)} + ${FLY_S.toFixed(2)}));
  float a = part.y * whole * (uTime - (uParts * ${STAGGER.toFixed(2)} + ${FLY_S.toFixed(2)}));
  vec2 c = part.zw;
  vec2 d = p.xy - c;
  p.xy = c + vec2(d.x * cos(a) - d.y * sin(a), d.x * sin(a) + d.y * cos(a));
  p += away * (1.0 - ease);
  // The scan: a front sweeping along x, lighting what it passes; the light fades behind it.
  float front = mod(uTime / ${SCAN_PERIOD.toFixed(1)}, 1.0) * ${SCAN_SPAN.toFixed(1)} - ${(SCAN_SPAN / 2).toFixed(1)};
  float behind = mod(front - position.x, ${SCAN_SPAN.toFixed(1)});
  vHot = exp(-behind * behind * 30.0);
  float lit = 0.5 + 0.5 * exp(-behind * 0.55);
  vColor = color * lit;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = max(0.5, -mv.z);
  vAlpha = smoothstep(0.0, 0.3, k) * (1.0 - 0.5 * smoothstep(14.0, 30.0, depth));
  gl_PointSize = clamp(0.07 * uScale / depth, 2.0, 9.0 * uPixelRatio) * (1.0 + 0.5 * vHot);
  gl_Position = projectionMatrix * mv;
}
`

/* The constellation's LiDAR dot: solid core, a little light round it, a hotter centre. */
const FRAG = `
uniform vec3 uHot;
varying vec3 vColor;
varying float vAlpha;
varying float vHot;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = length(q);
  if (r > 1.0 || vAlpha < 0.01) discard;
  float core = 1.0 - smoothstep(0.34, 0.44, r);
  float glow = exp(-r * r * 5.0) * 0.42 * (1.0 - r);
  float a = clamp(core + glow * (1.0 - core), 0.0, 1.0) * vAlpha;
  vec3 c = mix(vColor, vec3(1.0), 0.18 * (1.0 - smoothstep(0.0, 0.3, r)));
  c = mix(c, uHot, vHot * 0.85);
  gl_FragColor = vec4(c, a);
  #include <colorspace_fragment>
}
`

interface Part {
  points: Array<[number, number, number]>
  spin: number
  centre: [number, number]
}

/** The machine, in the order it is put together. */
function gearbox(random: () => number, initial: number): Part[] {
  let density = initial
  const parts: Part[] = []
  // Points land on scan lines, as a real LiDAR's do, rather than anywhere.
  const push = (
    pts: Array<[number, number, number]>,
    spin = 0,
    centre: [number, number] = [0, 0]
  ): void => {
    // A turning part keeps its points as sampled: snapped lines would turn with it and read as streaks.
    const lines =
      spin === 0
        ? pts.map(([x, y, z]): [number, number, number] => [x, Math.round(y / 0.075) * 0.075, z])
        : pts
    parts.push({ points: lines, spin, centre })
  }
  const box = (
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number
  ): Array<[number, number, number]> => {
    const n = Math.round((w * h + h * d + w * d) * 2 * density)
    const pts: Array<[number, number, number]> = []
    const faces = [w * h, w * h, h * d, h * d, w * d, w * d]
    const total = faces.reduce((a, b) => a + b, 0)
    for (let i = 0; i < n; i++) {
      let r = random() * total
      let f = 0
      while (r > faces[f] && f < 5) r -= faces[f++]
      const u = random() - 0.5
      const v = random() - 0.5
      const sgn = f % 2 === 0 ? 0.5 : -0.5
      if (f < 2) pts.push([cx + u * w, cy + v * h, cz + sgn * d])
      else if (f < 4) pts.push([cx + sgn * w, cy + u * h, cz + v * d])
      else pts.push([cx + u * w, cy + sgn * h, cz + v * d])
    }
    return pts
  }
  /** A cylinder along z. */
  const cyl = (
    cx: number,
    cy: number,
    cz: number,
    r: number,
    len: number
  ): Array<[number, number, number]> => {
    const side = 2 * Math.PI * r * len
    const cap = Math.PI * r * r
    const n = Math.round((side + 2 * cap) * density)
    const pts: Array<[number, number, number]> = []
    for (let i = 0; i < n; i++) {
      const a = random() * Math.PI * 2
      if (random() * (side + 2 * cap) < side)
        pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, cz + (random() - 0.5) * len])
      else {
        const rr = Math.sqrt(random()) * r
        pts.push([
          cx + Math.cos(a) * rr,
          cy + Math.sin(a) * rr,
          cz + (random() < 0.5 ? -0.5 : 0.5) * len
        ])
      }
    }
    return pts
  }
  /** A spur gear in the xy plane: two toothed faces, the rim, and a hub hole. */
  const gear = (
    cx: number,
    cy: number,
    cz: number,
    r: number,
    teeth: number,
    thick: number
  ): Array<[number, number, number]> => {
    const rim = (a: number): number => r + 0.24 * (Math.cos(a * teeth) > 0.1 ? 1 : 0)
    const n = Math.round((2 * Math.PI * r * r + 2 * Math.PI * r * thick * 1.6) * density)
    const pts: Array<[number, number, number]> = []
    for (let i = 0; i < n; i++) {
      const a = random() * Math.PI * 2
      if (random() < 0.55) {
        const rr = 0.28 + Math.sqrt(random()) * (rim(a) - 0.28)
        // Four lightening holes, so it reads as a gear rather than a disc.
        const ha = Math.round((a / (Math.PI * 2)) * 4) * (Math.PI / 2)
        const hx = Math.cos(a) * rr - Math.cos(ha) * r * 0.55
        const hy = Math.sin(a) * rr - Math.sin(ha) * r * 0.55
        if (hx * hx + hy * hy < (r * 0.2) ** 2) continue
        pts.push([
          cx + Math.cos(a) * rr,
          cy + Math.sin(a) * rr,
          cz + (random() < 0.5 ? -0.5 : 0.5) * thick
        ])
      } else {
        const rr = rim(a)
        pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, cz + (random() - 0.5) * thick])
      }
    }
    return pts
  }

  const big: [number, number] = [-1.35, 0.6]
  const small: [number, number] = [1.35, 0.6]
  const full = density
  density = full * 0.4
  push(box(0, -1.6, 0, 7.2, 0.35, 4.4))
  density = full
  push(box(-1.35, -0.55, -1.3, 0.55, 2.0, 0.5))
  push(box(1.35, -0.55, -1.3, 0.55, 2.0, 0.5))
  push(cyl(big[0], big[1], 0, 0.17, 3.2), 0.9, big)
  density = full * 1.7
  push(gear(big[0], big[1], 0.15, 1.55, 16, 0.42), 0.9, big)
  density = full
  push(cyl(small[0], small[1], 0, 0.17, 3.2), -1.5, small)
  density = full * 1.7
  push(gear(small[0], small[1], 0.15, 0.93, 10, 0.42), -1.5, small)
  density = full
  push(cyl(small[0], small[1], -2.45, 0.75, 1.5))
  for (const [x, z] of [
    [-3.2, -1.8],
    [3.2, -1.8],
    [-3.2, 1.8],
    [3.2, 1.8]
  ])
    // A bolt stands up: the cylinder turned from z onto y.
    push(
      cyl(x, -1.3, z, 0.16, 0.3).map(
        ([px, py, pz]) => [px, -1.3 + (pz - z), z + (py + 1.3)] as [number, number, number]
      )
    )
  return parts
}

const factory: SceneFactory = (context) => {
  const s = stage(context)
  const { dark, hues, ink } = s.tones
  const out = unitOutput(context.rows, 'component')
  const random = rng(hashSeed(`component ${context.year}`))
  const all = gearbox(random, 130)
  const shown = Math.max(6, Math.min(all.length, markPlan(out.quantity, all.length).marks))
  const parts = all.slice(0, shown)
  const gold = new Color(HERO_GOLD)

  const n = parts.reduce((sum, p) => sum + p.points.length, 0)
  const position = new Float32Array(n * 3)
  const color = new Float32Array(n * 3)
  const part = new Float32Array(n * 4)
  const away = new Float32Array(n * 3)
  let i = 0
  parts.forEach((p, order) => {
    // The plate takes the first colour; the parts on it never share it.
    // The part that completes the machine is the hero, in gold.
    const c =
      order === parts.length - 1
        ? gold
        : order === 0 || hues.length < 2
          ? hues[0]
          : hues[1 + ((order - 1) % (hues.length - 1))]
    // Each part flies in from its own direction: out, up and toward the camera.
    const dir = [(random() - 0.5) * 14, 5 + random() * 6, (random() - 0.2) * 10]
    for (const pt of p.points) {
      position.set(pt, i * 3)
      color.set([c.r, c.g, c.b], i * 3)
      part.set([order, p.spin, p.centre[0], p.centre[1]], i * 4)
      away.set(dir, i * 3)
      i++
    }
  })
  const geo = s.track(new BufferGeometry())
  geo.setAttribute('position', new BufferAttribute(position, 3))
  geo.setAttribute('color', new BufferAttribute(color, 3))
  geo.setAttribute('part', new BufferAttribute(part, 4))
  geo.setAttribute('away', new BufferAttribute(away, 3))
  const mat = s.track(
    new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTime: { value: 0 },
        uScale: { value: s.pointScale() },
        uPixelRatio: { value: context.renderer.getPixelRatio() },
        uParts: { value: shown },
        uHot: { value: dark ? ink.clone().lerp(hues[0], 0.1) : ink.clone() }
      },
      transparent: true,
      depthWrite: false,
      blending: dark ? AdditiveBlending : NormalBlending
    })
  )
  const points = new Points(geo, mat)
  points.frustumCulled = false
  const box = context.textBox
  const side = (box.left + box.right) / 2 < 0.5 ? 1 : -1
  const open = 0.5 + (openX(box) - 0.5) * 0.65
  points.position.x = 0
  s.scene.add(points)

  const settled = shown * STAGGER + FLY_S + 1.5
  const draw = (t: number): void => {
    const sec = t / 1000
    mat.uniforms.uTime.value = sec
    // A slow swing in front of the gears, never round to where they are edge-on.
    const a = -side * 0.3 + Math.sin(sec * 0.16) * 0.38
    s.camera.position.set(Math.sin(a) * 23, 6, Math.cos(a) * 23)
    s.camera.lookAt(0, -0.4, 0)
    aimStretched(s.camera, open)
    s.render()
  }

  return {
    introMs: 0,
    frame: draw,
    still: () => draw(settled * 1000),
    resize: (w, h) => {
      s.resize(w, h)
      mat.uniforms.uScale.value = s.pointScale()
    },
    skipIntro: () => {},
    dispose: s.dispose
  }
}

export default factory
