/**
 * `bigday`: black ink spilled across rough paper. The stain covers exactly
 * 15/24 of the page - the biggest day is as much of the page as that many
 * hours are of the day - and the headline sits on the dry paper beside it.
 *
 * How it is made (ported from the approved motion prototype):
 * - A coarse arrival-time field (Dijkstra over a rough, grain-streaked,
 *   channelled speed field, once, on the CPU) sets the large shape.
 * - At full device resolution the sheet's tooth, grain and fibres (generated
 *   once into textures) push the edge in and out, and ink wicks ahead along
 *   fibres as capillary tendrils. Thick ink is near-black and glossy while
 *   wet; thin ink shows the tooth.
 * - The ink keeps clear of the type and the chrome by a soft margin of its own,
 *   and the text mask (`textMask()`) feeds the same guard, so under the text
 *   and the controls the stain's own rough edge retreats to the bare sheet
 *   rather than fading to a soft pale blot.
 * - **The area is measured, not trusted.** The rough edge moves the boundary
 *   from where the coarse field put it, so at load (and on every resize) the
 *   final stain is rendered to a target and a bias is solved so that it is
 *   15/24 of the drawing area.
 *
 * The field, the drops and the type margins live in a fixed 1600x900 design
 * space and are stretched onto the window; the sheet's own tooth is in real
 * pixels. Draw calls: 1 (a full-screen triangle).
 */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DataTexture,
  FloatType,
  GLSL3,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  RGBAFormat,
  RedFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget
} from 'three'
import { textLines } from '@shared/wrappedScenes/week'
import type { SceneContext, SceneFactory } from '../scene'
import { TEXT_MASK_GLSL } from '../textMask'

const DW = 1600
const DH = 900
const GW = 800
const GH = 450
const SPREAD = 5.2
const AREA = 15 / 24
/** Seconds at which the stain is fully spread and calibrated. */
const CAL_T = 12
/** The text waits at most this long; the spread carries on under it. */
const INTRO_MS = 3000
/** Where a skipped intro lands: the spread complete. */
const SKIP_T = SPREAD

// ---- seeded noise (CPU, once, for the coarse arrival field) ----
function hash(ix: number, iy: number, s: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(s, 1442695041)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967295
}
function vnoise(x: number, y: number, s: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const u = fx * fx * (3 - 2 * fx)
  const v = fy * fy * (3 - 2 * fy)
  const a = hash(ix, iy, s)
  const b = hash(ix + 1, iy, s)
  const c = hash(ix, iy + 1, s)
  const d = hash(ix + 1, iy + 1, s)
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1
}
function fbm(x: number, y: number, s: number, oct: number): number {
  let t = 0
  let a = 0.5
  let n = 0
  for (let i = 0; i < oct; i++) {
    t += a * vnoise(x, y, s + i * 17)
    n += a
    x *= 2
    y *= 2
    a *= 0.5
  }
  return t / n
}
function seeded(seed: number): () => number {
  let s = seed
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296
}
const sat = (x: number): number => Math.min(1, Math.max(0, x))
const ease = (u: number): number => 1 - Math.pow(1 - u, 2.4)

type Rect = [number, number, number, number]
function sdRect(x: number, y: number, r: Rect): number {
  const dx = Math.max(r[0] - x, x - r[2])
  const dy = Math.max(r[1] - y, y - r[3])
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0)
}

type Drop = [number, number, number, number, number, number]
interface Field {
  F: Float32Array
  thrF: number
  drops: Drop[]
}

/**
 * What stays dry, as [rect, margin] in design pixels.
 *
 * The three type rects were fractions of the host's text box, read off the
 * prototype's layout. They were close and they were not the words: at
 * 1900x1000 the headline's rect ended eight CSS px above the bottom of
 * `15.0 h`, so the stain's hard guard - which keeps it about eight design px
 * off a rect - ran onto the descenders and the right-hand glyphs, and cobalt
 * on wet ink reads 1.00:1 over a tenth of the headline. The lines are
 * measured now (`textLines`, main.css's own sizes), **unioned** with the old
 * fractions rather than replacing them: a measure taken before Archivo has
 * loaded errs narrow, and the union can only ever keep more paper dry than
 * the shape that was approved.
 */
function keepRegions(ctx: SceneContext): [Rect, number][] {
  const box = ctx.textBox
  const bx = box.left * DW
  const by = box.top * DH
  const bw = (box.right - box.left) * DW
  const bh = (box.bottom - box.top) * DH
  // The three lines as fractions of the box (measured from the prototype's layout, plus slack).
  const line = (x0: number, x1: number, y0: number, y1: number): Rect => [
    bx + x0 * bw,
    by + y0 * bh,
    bx + x1 * bw,
    by + y1 * bh
  ]
  const type: Rect[] = [
    line(0.036, 0.58, 0.157, 0.447),
    line(0.028, 0.4, 0.505, 0.586),
    line(0.028, 0.37, 0.637, 0.681)
  ]
  const probe = document.createElement('canvas').getContext('2d')
  const measured =
    probe === null
      ? null
      : textLines(ctx.slide, ctx.width, ctx.height, (text, font) => {
          probe.font = font
          return probe.measureText(text).width
        })
  // CSS px onto the 1600x900 design space the field and the drops live in.
  const sx = DW / Math.max(1, ctx.width)
  const sy = DH / Math.max(1, ctx.height)
  // One measured rect per line of text, or the fractions stand: a wrapped
  // headline returns more rects than there are lines and the two lists stop
  // describing the same thing.
  const spoken = [ctx.slide.headline, ctx.slide.caption, ctx.slide.detail].filter(
    (t) => t !== undefined && t !== ''
  ).length
  if (measured?.length === spoken)
    measured.forEach((m, i) => {
      const t = type[i]
      if (t === undefined) return
      type[i] = [
        Math.min(t[0], m.l * sx),
        Math.min(t[1], m.t * sy),
        Math.max(t[2], m.r * sx),
        Math.max(t[3], m.b * sy)
      ]
    })
  return [
    [type[0], 95],
    [type[1], 60],
    [type[2], 50],
    [[18, 8, 1582, 22], 70],
    [[1521, 26, 1582, 54], 50],
    [[783, 846, 820, 863], 60],
    [[1475, 838, 1552, 873], 55],
    [[48, 838, 128, 873], 40]
  ]
}

const fieldCache = new Map<string, Field>()

function buildField(keep: [Rect, number][]): Field {
  const rnd = seeded(7)
  const W = DW
  const H = DH
  const sp = new Float32Array(GW * GH)
  const tongue = (x: number, y: number, pts: number[][], w: number): number => {
    let best = 1e9
    for (let k = 0; k + 1 < pts.length; k++) {
      const [ax, ay] = pts[k]
      const [bx, by] = pts[k + 1]
      const vx = bx - ax
      const vy = by - ay
      const h = sat(((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy))
      best = Math.min(best, Math.hypot(x - ax - vx * h, y - ay - vy * h))
    }
    return Math.exp(-((best / w) ** 2))
  }
  for (let j = 0; j < GH; j++) {
    for (let i = 0; i < GW; i++) {
      const x = ((i + 0.5) * W) / GW
      const y = ((j + 0.5) * H) / GH
      let s = Math.exp(
        1.0 * fbm(x / 240, y / 240, 21, 3) +
          0.7 * fbm(x / 150, y / 46, 22, 3) +
          0.45 * fbm(x / 40, y / 40, 23, 2)
      )
      const ridge = 1 - Math.min(1, Math.abs(2.2 * fbm(x / 170, y / 115, 29, 3)))
      s *= 1 + 4 * ridge ** 8
      if (vnoise(x / 40, y / 40, 24) > 0.84) s *= 0.03
      const bay = (cx: number, cy: number, rx: number, ry: number): number => {
        const q = Math.hypot((x - cx) / rx, (y - cy) / ry) + 0.35 * fbm(x / 90, y / 90, 25, 2)
        return q < 1 ? 0.004 + 0.996 * q * q * q : 1
      }
      s *=
        bay(470, -10, 170, 150) *
        bay(1040, -20, 200, 170) *
        bay(1360, 0, 120, 120) *
        bay(1250, 940, 150, 150)
      const wob = 1 + 0.5 * fbm(x / 110, y / 110, 28, 2)
      s *=
        1 +
        3.5 *
          tongue(
            x,
            y,
            [
              [1000, 200],
              [640, 110],
              [330, 100],
              [90, 150]
            ],
            70 * wob
          ) +
        3.2 *
          tongue(
            x,
            y,
            [
              [980, 720],
              [620, 790],
              [330, 770],
              [60, 740]
            ],
            80 * wob
          ) +
        1.5 *
          tongue(
            x,
            y,
            [
              [1150, 120],
              [880, 70],
              [690, 80]
            ],
            55 * wob
          )
      for (const [o, m0] of keep) {
        const m = m0 * (1 + 0.85 * fbm(x / 90, y / 70, 26, 3))
        const d = sdRect(x, y, o)
        if (d < m) s *= d <= 0 ? 0.001 : Math.max(0.001, (d / m) ** 2.5)
      }
      sp[j * GW + i] = s
    }
  }
  // Arrival time from the pour off the right edge (Dijkstra, 16-neighbour to soften the grid).
  const N = GW * GH
  const F = new Float32Array(N).fill(1e9)
  const hk = new Float32Array(N * 4)
  const hv = new Int32Array(N * 4)
  let hn = 0
  const push = (k: number, v: number): void => {
    let i = hn++
    while (i > 0) {
      const p = (i - 1) >> 1
      if (hk[p] <= k) break
      hk[i] = hk[p]
      hv[i] = hv[p]
      i = p
    }
    hk[i] = k
    hv[i] = v
  }
  const pop = (): number => {
    const v = hv[0]
    const k = hk[--hn]
    const vv = hv[hn]
    let i = 0
    for (;;) {
      let c = 2 * i + 1
      if (c >= hn) break
      if (c + 1 < hn && hk[c + 1] < hk[c]) c++
      if (hk[c] >= k) break
      hk[i] = hk[c]
      hv[i] = hv[c]
      i = c
    }
    hk[i] = k
    hv[i] = vv
    return v
  }
  for (let j = Math.floor(GH * 0.3); j < GH * 0.62; j++) {
    const v = j * GW + GW - 1
    F[v] = 40 * (1 + fbm(j / 30, 0, 27, 2))
    push(F[v], v)
  }
  const NB = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
    [2, 1],
    [2, -1],
    [-2, 1],
    [-2, -1],
    [1, 2],
    [1, -2],
    [-1, 2],
    [-1, -2]
  ]
  const step = W / GW
  const done = new Uint8Array(N)
  while (hn) {
    const v = pop()
    if (done[v]) continue
    done[v] = 1
    const i = v % GW
    const j = (v / GW) | 0
    const f = F[v]
    const s0 = sp[v]
    for (const [di, dj] of NB) {
      const a = i + di
      const b = j + dj
      if (a < 0 || b < 0 || a >= GW || b >= GH) continue
      const u = b * GW + a
      if (done[u]) continue
      let inv = 0.5 / s0 + 0.5 / sp[u]
      if (di * di + dj * dj > 2) {
        inv =
          (inv +
            1 /
              sp[
                (j + (Math.abs(dj) > 1 ? Math.sign(dj) : 0)) * GW +
                  i +
                  (Math.abs(di) > 1 ? Math.sign(di) : 0)
              ]) /
          1.5
      }
      const nf = f + Math.hypot(di, dj) * step * inv
      if (nf < F[u]) {
        F[u] = nf
        push(nf, u)
      }
    }
  }
  for (let v = 0; v < N; v++) F[v] = Math.min(F[v], 2e5)
  const thrF = Float32Array.from(F).sort()[Math.floor(N * AREA)]
  const Fat = (x: number, y: number): number =>
    F[
      Math.min(GH - 1, Math.max(0, Math.floor((y * GH) / H))) * GW +
        Math.min(GW - 1, Math.max(0, Math.floor((x * GW) / W)))
    ]
  // drops: [x, y, r, appear t, angle, elongation]
  const drops: Drop[] = []
  const clear = (x: number, y: number, r: number): boolean =>
    !keep.some(([o, m]) => sdRect(x, y, o) < Math.min(m, 14) + r + 4) &&
    !drops.some((d) => Math.hypot(d[0] - x, d[1] - y) < (d[2] + r) * 1.6 + 3)
  const ang = (x: number, y: number): number => Math.atan2(y - 450, x - 1700)
  let tries = 0
  // satellites thrown off the front as it nears them
  while (drops.length < 14 && tries++ < 40000) {
    const x = 20 + rnd() * (W - 40)
    const y = 20 + rnd() * (H - 40)
    const r = 1.5 + Math.pow(rnd(), 3) * 11
    const f = Fat(x, y)
    if (f < thrF + 30 || f > thrF * 1.2 || !clear(x, y, r)) continue
    drops.push([
      x,
      y,
      r,
      SPREAD * (1 - Math.pow(1 - (0.55 + 0.35 * rnd()), 1 / 2.4)),
      ang(x, y),
      1 + rnd() * 0.5
    ])
  }
  // splatter from the impact, landing across the left of the page in a few sprays
  const sprays: [number, number, number, number][] = [
    [690, 250, 26, 150],
    [470, 600, 30, 170],
    [250, 105, 18, 120],
    [660, 820, 16, 120],
    [70, 450, 14, 110],
    [340, 285, 10, 140]
  ]
  for (const [cx, cy, n, spread] of sprays) {
    for (let k = 0, tr = 0; k < n && tr < 4000; tr++) {
      const a = rnd() * Math.PI * 2
      const d = spread * Math.sqrt(rnd())
      const x = cx + Math.cos(a) * d * 1.3
      const y = cy + Math.sin(a) * d * 0.8
      const r = 0.7 + Math.pow(rnd(), 4) * 9
      if (x < 8 || y < 30 || x > W - 8 || y > H - 8 || !clear(x, y, r) || Fat(x, y) < thrF + 20)
        continue
      const fly = 0.12 + (Math.hypot(x - 1700, y - 450) / 1600) * 0.5
      const an = ang(x, y)
      const el = 1 + Math.pow(rnd(), 2) * (r < 3 ? 2.2 : 0.8)
      drops.push([x, y, r, fly, an, el])
      k++
      // a fast drop leaves a short tail of smaller ones behind it, toward the source
      if (r > 3.5 && rnd() < 0.5) {
        for (let q = 1; q <= 2; q++) {
          const tx = x - Math.cos(an) * r * (2.4 * q + 1)
          const ty = y - Math.sin(an) * r * (2.4 * q + 1)
          const tr2 = r * (0.42 - q * 0.12)
          if (clear(tx, ty, tr2)) drops.push([tx, ty, tr2, fly - 0.01, an, 1.3])
        }
      }
    }
  }
  return { F, thrF, drops }
}

/** Device-resolution canvas: R = drop falloff, G = appear time, B = paper fibres. */
function detailCanvas(field: Field, cw: number, ch: number): HTMLCanvasElement {
  const rnd = seeded(99)
  const c = document.createElement('canvas')
  c.width = cw
  c.height = ch
  const g = c.getContext('2d')
  if (g === null) return c
  g.fillStyle = '#000'
  g.fillRect(0, 0, cw, ch)
  g.globalCompositeOperation = 'lighter'
  g.scale(cw / DW, ch / DH)
  g.lineCap = 'round'
  // fibres: long, gently curved, a slight bias along the sheet's grain
  for (let i = 0; i < 16000; i++) {
    const x = rnd() * DW
    const y = rnd() * DH
    const a = (rnd() - 0.5) * Math.PI * (rnd() < 0.7 ? 0.8 : 2)
    const L = 6 + Math.pow(rnd(), 1.8) * 30
    const bend = (rnd() - 0.5) * 0.9
    g.strokeStyle = `rgba(0,0,255,${0.3 + rnd() * 0.5})`
    g.lineWidth = 0.35 + rnd() * 0.4
    g.beginPath()
    g.moveTo(x, y)
    g.quadraticCurveTo(
      x + Math.cos(a + bend) * L * 0.5,
      y + Math.sin(a + bend) * L * 0.5,
      x + Math.cos(a) * L,
      y + Math.sin(a) * L
    )
    g.stroke()
  }
  for (const [x, y, r, t, an, el] of field.drops) {
    const rr = r / 0.75
    const T = Math.round(sat(t / 8) * 255)
    g.save()
    g.translate(x, y)
    g.rotate(an)
    g.scale(el, 1)
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, rr)
    gr.addColorStop(0, `rgb(255,${T},0)`)
    gr.addColorStop(1, `rgb(0,${T},0)`)
    g.fillStyle = gr
    g.beginPath()
    g.arc(0, 0, rr, 0, Math.PI * 2)
    g.fill()
    g.restore()
  }
  return c
}

const VS = `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`
const NOISE = `
uint hu(uvec2 v){ v = v * 1664525u + 1013904223u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u; return v.x ^ v.y; }
float hf(vec2 i){ return float(hu(uvec2(ivec2(i) + 40000))) / 4294967295.; }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p), u = f*f*(3.-2.*f); return mix(mix(hf(i), hf(i+vec2(1,0)), u.x), mix(hf(i+vec2(0,1)), hf(i+vec2(1,1)), u.x), u.y); }
float fb(vec2 p, int o){ float t = 0., a = .5, n = 0.; for (int i = 0; i < 6; i++) { if (i >= o) break; t += a * vn(p); n += a; p = p * 2.03 + 17.1; a *= .5; } return t / n; }`
// Once: the sheet's surface at device resolution. R = height (cold-press tooth), G = grain-stretched roughness, B = fine
const PAPER = `
layout(location = 0) out highp vec4 outColor;
uniform vec2 uRes; uniform float uDpr;
${NOISE}
void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y*uDpr - gl_FragCoord.y) / uDpr;
  float tooth = fb(p / 6.5, 3);
  float h = .5 * tooth + .3 * fb(p / 40., 4) + .2 * fb(p / 2.6, 2);
  float m = .7 * fb(p * vec2(1./75., 1./24.), 5) + .3 * fb(p / 28., 3);
  outColor = vec4(h, m, fb(p / 5.5, 3), 1.);
}`
const FS = `
layout(location = 0) out highp vec4 outColor;
uniform sampler2D uF, uP, uX;
uniform float uThr, uT, uBias, uWet, uRim, uCreep, uDpr;
uniform vec2 uRes, uLight, uScale;
uniform vec4 uK[8];
uniform vec3 uPaper, uAbs, uGloss;
uniform float uMaskOn;
${TEXT_MASK_GLSL}
const vec2 DS = vec2(${DW}., ${DH}.);
float smin(float a, float b, float k){ float h = clamp(.5 + .5*(b-a)/k, 0., 1.); return mix(b, a, h) - k*h*(1.-h); }
float sdR(vec2 p, vec4 r){ vec2 d = max(r.xy - p, p - r.zw); return length(max(d, 0.)) + min(max(d.x, d.y), 0.); }
vec3 toS(vec3 c){ return mix(c*12.92, 1.055*pow(c, vec3(1./2.4)) - .055, step(.0031308, c)); }
void main(){
  // p is in design pixels; everything below that is a distance is in them too.
  vec2 pc = vec2(gl_FragCoord.x, uRes.y*uDpr - gl_FragCoord.y) / uDpr;
  vec2 p = pc * uScale;
  vec2 uv = p / DS, e = 1. / vec2(${GW}., ${GH}.), ud = gl_FragCoord.xy / (uRes * uDpr), px = 1. / (uRes * uDpr);
  float F = texture(uF, uv).r, cl = uThr + 250.;
  #define TF(o) min(texture(uF, uv + o).r, cl)
  vec2 g = vec2(TF(vec2(e.x,0)) - TF(-vec2(e.x,0)), TF(vec2(0,e.y)) - TF(-vec2(0,e.y))) / (4. * DS.x / ${GW}. * .5);
  float sd = (min(F, cl) - uThr) / max(length(g), .3);
  // drops, from the detail canvas: continuous falloff, so no seam at their outer radius
  vec4 X = texture(uX, ud);
  float rho = 1. - X.r, tA = X.g * 8.;
  float k = .75 * smoothstep(tA, tA + .1, uT) * (1. + .12 * smoothstep(tA, tA + 4., uT)) * step(.002, X.r);
  float gr = length(vec2(dFdx(rho) * uDpr / uScale.x, dFdy(rho) * uDpr / uScale.y));
  float sdd = gr > 1e-4 ? (rho - k) / gr : 99.;
  sd = smin(sd, sdd, 2.);
  // the sheet: raised tooth resists, grain roughness staggers the front, fibres wick ahead of it
  vec4 P4 = texture(uP, ud);
  float hx = texture(uP, ud + vec2(px.x, 0)).r - P4.r, hy = texture(uP, ud + vec2(0, px.y)).r - P4.r;
  float ko = 1e9; for (int i = 0; i < 8; i++) ko = min(ko, sdR(p, uK[i]));
  float near = smoothstep(uThr + 90., uThr + 20., F);
  float wick = X.b * (8. + 6. * uCreep) * smoothstep(0., 24., ko) * near;
  float base = sd + 10. * (P4.r - .5) + 30. * (P4.g - .5) + 4. * (P4.b - .5) + uBias;
  float sdr = base - wick;
  near += step(.002, X.r);
  sdr = max(sdr, 8. + 30. * (P4.g - .5) - ko); // never onto the type or the chrome
  // the mask as a distance: dry from about 0.8 inward, the edge roughened by the grain
  sdr = max(sdr, 8. + 30. * (P4.g - .5) - 40. * (1. - textMask() * uMaskOn));
  float cov = smoothstep(.6, -.6, sdr);
  float ins = max(-sdr, 0.), out_ = max(sdr, 0.);
  float thick = smoothstep(1., 26., ins), pool = clamp(1. - F / uThr, 0., 1.), feather = cov * smoothstep(0., 6., base);
  // thin ink sits in the valleys of the tooth, so the paper shows through near the edges;
  // thick ink is near-black; pigment collects in a crisp line at the edge
  float thin = .8 + .7 * (.5 - P4.r) + .2 * (P4.g - .5);
  float D = cov * (mix(thin, (1.05 + .9 * pool + .3 * (P4.g - .5)) * (1. + .3 * (.5 - P4.r)), thick) + uRim * 1.1 * exp(-ins / 1.3)) * (1. - .6 * feather);
  // the tooth's peaks stay dry where the ink is thin, leaving white pits just inside the edge
  D *= 1. - smoothstep(.6, .62, P4.r + .1 * (P4.b - .5)) * exp(-ins / 12.);
  vec3 L = normalize(vec3(-.6, .75, .4));
  float shade = 1. + clamp(3. * dot(vec2(hx, -hy), L.xy), -.03, .03);
  vec3 Pc = uPaper * shade;
  vec3 col = Pc * exp(-uAbs * min(D, 1.) - vec3(2.4) * max(D - 1., 0.));
  // water runs ahead of the pigment and darkens the sheet while wet, leaving a faint tide line
  float nr = clamp(near, 0., 1.) * (1. - cov);
  col *= 1. - nr * (.11 * uWet * exp(-out_ / 9.) + .07 * (1. - uWet) * smoothstep(4., 6., out_) * smoothstep(10., 7., out_));
  // wet gloss: thick ink is a flat mirror, thin ink follows the tooth
  vec2 tilt = vec2(hx, -hy) * 20. * (1. - thick);
  vec3 N = normalize(vec3(tilt, 1.)), P3 = vec3(p.x, DS.y - p.y, 0.);
  vec3 Lp = normalize(vec3(uLight.x, DS.y - uLight.y, 900.) - P3), V = normalize(vec3(800., 450., 1700.) - P3), Hh = normalize(Lp + V);
  float nh = max(dot(N, Hh), 0.);
  col += uGloss * cov * uWet * .3 * pow(nh, 300.) * smoothstep(.4, 1.4, D) * smoothstep(.03, .15, length(tilt));
  outColor = vec4(toS(clamp(col, 0., 1.)), 1.);
}`

const LUT = new Float32Array(256).map((_, i) => {
  const c = i / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
})
/** A palette hex as linear-light [r, g, b]. */
function linear(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [LUT[(n >> 16) & 255], LUT[(n >> 8) & 255], LUT[n & 255]]
}
const luma = (c: number[]): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
/** The ink never gets the gloss of a mirror: this much of the light's colour. */
const GLOSS = 0.92
/** Calibration renders at this fraction of each dimension (1/16 the pixels); the bias is in design pixels. */
const CAL_SCALE = 0.25
const RESIZE_DEBOUNCE_MS = 150
/** Found biases, keyed on size, pixel ratio and type margins: the search is deterministic. */
const biasCache = new Map<string, number>()

const createScene: SceneFactory = (ctx) => {
  const { renderer } = ctx
  renderer.extensions.get('OES_texture_float_linear')

  // Every colour comes from the slide's palette: paper is its ground, ink its ink, gloss its light.
  const paper = linear(ctx.palette.background)
  const ink = linear(ctx.palette.hues.ink)
  const gloss = linear(ctx.palette.hues.light).map((c) => c * GLOSS)
  const inkCut = 0.6 * luma(paper)
  const keep = keepRegions(ctx)
  const cacheKey = JSON.stringify(keep)
  let field = fieldCache.get(cacheKey)
  if (field === undefined) {
    field = buildField(keep)
    fieldCache.set(cacheKey, field)
  }
  const fld = field

  const tri = new BufferGeometry()
  tri.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)
  )
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const fieldTex = new DataTexture(fld.F, GW, GH, RedFormat, FloatType)
  fieldTex.minFilter = LinearFilter
  fieldTex.magFilter = LinearFilter
  fieldTex.generateMipmaps = false
  fieldTex.needsUpdate = true

  const rects = Array.from({ length: 8 }, () => new Vector4())
  const u = {
    uF: { value: fieldTex },
    uP: { value: null as unknown },
    uX: { value: null as unknown },
    uThr: { value: fld.thrF },
    uT: { value: 0 },
    uBias: { value: 0 },
    uWet: { value: 1 },
    uRim: { value: 0.4 },
    uCreep: { value: 0 },
    uDpr: { value: 1 },
    uRes: { value: new Vector2(1, 1) },
    uScale: { value: new Vector2(1, 1) },
    uLight: { value: new Vector2() },
    uK: { value: rects },
    uPaper: { value: new Vector3(...paper) },
    // Beer-Lambert: D = 1 is exactly the palette's ink on the palette's paper.
    uAbs: { value: new Vector3(...paper.map((c, i) => Math.log(c / ink[i]))) },
    uGloss: { value: new Vector3(...gloss) },
    // Off while calibrating: the mask is screen-sized and the area target is not.
    uMaskOn: { value: 1 },
    ...ctx.textMask
  }
  const inkMat = new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: VS,
    fragmentShader: FS,
    uniforms: u,
    depthTest: false,
    depthWrite: false
  })
  const paperMat = new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: VS,
    fragmentShader: PAPER,
    uniforms: { uRes: u.uRes, uDpr: u.uDpr },
    depthTest: false,
    depthWrite: false
  })
  const mesh = new Mesh(tri, inkMat)
  mesh.frustumCulled = false
  const pass = new Scene()
  pass.add(mesh)

  let paperRT: WebGLRenderTarget | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let skipAt: number | null = null
  let skipped = false
  let disposed = false
  let detailTex: CanvasTexture | null = null

  function chrome(w: number, h: number): void {
    // The chrome keeps its CSS-pixel size and its corner, so it is placed from the edges.
    const sx = DW / w
    const sy = DH / h
    const r = (l: number, t: number, rr: number, b: number): [number, number, number, number] => [
      l * sx,
      t * sy,
      rr * sx,
      b * sy
    ]
    const set: [number, number, number, number][] = [
      [keep[0][0][0], keep[0][0][1], keep[0][0][2], keep[0][0][3]],
      [keep[1][0][0], keep[1][0][1], keep[1][0][2], keep[1][0][3]],
      [keep[2][0][0], keep[2][0][1], keep[2][0][2], keep[2][0][3]],
      r(18, 8, w - 18, 22),
      r(w - 79, 26, w - 18, 54),
      r(w / 2 - 17, h - 54, w / 2 + 20, h - 37),
      r(w - 125, h - 62, w - 48, h - 27),
      r(48, h - 62, 128, h - 27)
    ]
    set.forEach((v, i) => rects[i].set(v[0], v[1], v[2], v[3]))
  }

  function draw(t: number): void {
    u.uThr.value = fld.thrF * ease(sat(t / SPREAD))
    u.uT.value = t
    u.uWet.value = 1 - 0.75 * sat((t - 3) / 10)
    u.uRim.value = 0.4 + 0.6 * ease(sat((t - 0.5) / 8))
    u.uCreep.value = ease(sat((t - 4) / 8))
    u.uLight.value.set(1350 + 90 * Math.sin(t * 0.07), 180 + 60 * Math.cos(t * 0.05))
    renderer.render(pass, camera)
  }

  /** Fraction of the target that reads as ink. */
  function inkFraction(rt: WebGLRenderTarget): number {
    const buf = new Uint8Array(rt.width * rt.height * 4)
    renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, buf)
    let ink = 0
    for (let i = 0; i < buf.length; i += 4) {
      if (LUT[buf[i]] * 0.2126 + LUT[buf[i + 1]] * 0.7152 + LUT[buf[i + 2]] * 0.0722 < inkCut) ink++
    }
    return ink / (rt.width * rt.height)
  }

  /*
   * The rough edge moves the boundary from where the coarse field put it, so
   * the finished stain is measured on a rendered frame and the bias found that
   * makes it 15/24. It reads the render target, never the screen.
   */
  function calibrate(cw: number, ch: number): void {
    const ratio = renderer.getPixelRatio()
    const key = `${cw}x${ch}@${ratio}|${cacheKey}`
    const known = biasCache.get(key)
    if (known !== undefined) {
      u.uBias.value = known
      return
    }
    const target = new WebGLRenderTarget(Math.round(cw * CAL_SCALE), Math.round(ch * CAL_SCALE), {
      type: UnsignedByteType,
      format: RGBAFormat,
      depthBuffer: false
    })
    const before = renderer.getRenderTarget()
    let lo = -30
    let hi = 30
    u.uDpr.value = ratio * CAL_SCALE
    u.uMaskOn.value = 0
    renderer.setRenderTarget(target)
    for (let i = 0; i < 9; i++) {
      u.uBias.value = (lo + hi) / 2
      draw(CAL_T)
      if (inkFraction(target) > AREA) lo = u.uBias.value
      else hi = u.uBias.value
    }
    u.uBias.value = (lo + hi) / 2
    if (Math.abs(u.uBias.value) > 29) console.warn('bigday: area bias hit its limit', u.uBias.value)
    biasCache.set(key, u.uBias.value)
    u.uDpr.value = ratio
    u.uMaskOn.value = 1
    renderer.setRenderTarget(before)
    target.dispose()
  }

  /** The size-dependent textures and the calibration; the expensive part of a resize. */
  function rebuild(w: number, h: number): void {
    const ratio = renderer.getPixelRatio()
    const cw = Math.round(w * ratio)
    const ch = Math.round(h * ratio)
    paperRT?.dispose()
    detailTex?.dispose()
    paperRT = new WebGLRenderTarget(cw, ch, {
      type: UnsignedByteType,
      format: RGBAFormat,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthBuffer: false
    })
    const before = renderer.getRenderTarget()
    // The sheet, rendered once into a texture the size of the canvas.
    mesh.material = paperMat
    renderer.setRenderTarget(paperRT)
    renderer.render(pass, camera)
    mesh.material = inkMat
    renderer.setRenderTarget(before)
    detailTex = new CanvasTexture(detailCanvas(fld, cw, ch))
    detailTex.minFilter = LinearFilter
    detailTex.magFilter = LinearFilter
    detailTex.generateMipmaps = false
    u.uP.value = paperRT.texture
    u.uX.value = detailTex
    calibrate(cw, ch)
  }

  /*
   * A resize updates what is cheap at once (the picture just stretches) and
   * rebuilds the textures and bias once the size has settled; the last bias
   * stands in meanwhile.
   */
  function resize(w: number, h: number): void {
    u.uDpr.value = renderer.getPixelRatio()
    u.uRes.value.set(w, h)
    u.uScale.value.set(DW / w, DH / h)
    chrome(w, h)
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      if (!disposed) rebuild(w, h)
    }, RESIZE_DEBOUNCE_MS)
  }
  u.uDpr.value = renderer.getPixelRatio()
  u.uRes.value.set(ctx.width, ctx.height)
  u.uScale.value.set(DW / ctx.width, DH / ctx.height)
  chrome(ctx.width, ctx.height)
  rebuild(ctx.width, ctx.height)

  return {
    introMs: INTRO_MS,
    frame(t) {
      if (skipped) {
        // A skip lands on one fixed post-spread moment, then carries on from it.
        skipAt ??= t
        draw(SKIP_T + (t - skipAt) / 1000)
      } else draw(t / 1000)
    },
    still() {
      // Reduced motion redraws straight after a resize, so do the pending rebuild now.
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
        rebuild(u.uRes.value.x, u.uRes.value.y)
      }
      draw(CAL_T)
    },
    resize,
    skipIntro() {
      skipped = true
    },
    dispose() {
      tri.dispose()
      inkMat.dispose()
      paperMat.dispose()
      fieldTex.dispose()
      disposed = true
      if (timer !== null) clearTimeout(timer)
      paperRT?.dispose()
      detailTex?.dispose()
    }
  }
}

export default createScene
