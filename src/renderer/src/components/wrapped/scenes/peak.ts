/**
 * `peak`: a moonrise over water, late at night (frame 09). A warm moon stands
 * half out of the sea at the right, its glade broken into thousands of flecks
 * of yellow, orange and pink that each glitter on their own clock, narrow at
 * the horizon and widening toward the viewer. Cobalt rises off the horizon
 * into the night, thin cloud strands are lit from below, a few stars show and
 * a low headland sits on the left.
 *
 * The slide draws no data: the headline names the hours.
 *
 * Light is dots and strands, never a smooth wash: the sky glow and the moon's
 * halo are a fine stipple whose dot size carries the brightness, the clouds
 * and the water's sky reflection are stretched-noise strands, and the glade is
 * instanced dashes. The moon is the one solid thing, a lit body with maria.
 *
 * Draw calls: the sky and water (one full-screen triangle), the glade (one
 * instanced draw), then a composite that caps the light right under each text
 * line at what 4.5:1 allows, measured from the slide's own text, and leaves
 * everything else alone. No plate or veil.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget
} from 'three'
import type { SceneFactory } from '../scene'

/** The text waits this long for the moon to clear the water. */
const INTRO_MS = 2400
/** still() and a skipped intro land here: the moon up, the glade at full. */
const SETTLED_MS = 3200
/** A skip eases to SETTLED over this long rather than cutting. */
const SKIP_EASE_MS = 450
const FLECKS = 9000
/** The slide's text lines, measured each frame so the cap hugs the words. */
const SELECTORS = ['.wrapped__headline', '.wrapped__caption', '.wrapped__detail']

/** A hex as the display value a target must hold to show it (the finish copies unencoded). */
const display = (hex: string): Vector3 => {
  const n = parseInt(hex.slice(1), 16)
  return new Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}
const lin = (v: number): number => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))
const lum = (c: Vector3): number => 0.2126 * lin(c.x) + 0.7152 * lin(c.y) + 0.0722 * lin(c.z)
/** The brightest grey a line of this colour (at this opacity) can sit on and keep 4.5:1. */
function capFor(hex: string, opacity: number): number {
  const fg = display(hex)
  let lo = 0
  let hi = 1
  for (let i = 0; i < 24; i++) {
    const g = (lo + hi) / 2
    const t = new Vector3(g, g, g).lerp(fg, opacity)
    const a = lum(t)
    const b = lum(new Vector3(g, g, g))
    if ((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5) lo = g
    else hi = g
  }
  return lin(lo) * 0.85
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x))
const easeOut = (x: number): number => 1 - Math.pow(1 - clamp01(x), 3)

const NOISE = /* glsl */ `
  // An integer hash (pcg2d) on the lattice: a float hash of large products rounds differently
  // in neighbouring cells on some GPUs, which showed as seams in the noise.
  float h21(vec2 p) {
    uvec2 v = uvec2(ivec2(floor(p)) + 65536);
    v = v * 1664525u + 1013904223u;
    v.x += v.y * 1664525u; v.y += v.x * 1664525u;
    v ^= v >> 16u;
    v.x += v.y * 1664525u; v.y += v.x * 1664525u;
    v ^= v >> 16u;
    return float(v.x ^ v.y) / 4294967295.0;
  }
  vec2 h22(vec2 p) { return vec2(h21(p), h21(p + vec2(57.0, 113.0))); }
  float vn(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { float s = 0.0; float a = 0.5; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + 11.7; a *= 0.5; } return s / 0.9375; }
`

const COLOURS = /* glsl */ `uniform vec3 cNight, cCobalt, cPink, cOrange, cYellow, cLight;`
// uS: device pixels per design pixel (the design is 900 tall); uHor, uMoon, uMR in device pixels.
const LAYOUT = /* glsl */ `uniform vec2 uRes; uniform float uS, uT, uHor, uMR, uLift; uniform vec2 uMoon;`

const SKY_FRAG = /* glsl */ `
  precision highp float;
  ${COLOURS}
  ${LAYOUT}
  ${NOISE}
  // Stipple: a dot per small cell whose area carries the brightness, so a glow is dots. Below a
  // quarter the dots stop shrinking and thin out at random instead, so a dark sky is a loose
  // scatter rather than a grid of specks. Returns about v on average.
  float stip(vec2 p, float cell, float v, float seed) {
    // On a turned screen, as halftone is, so the cells never line up into stripes.
    p = mat2(0.866, 0.5, -0.5, 0.866) * p;
    vec2 id = floor(p / cell);
    vec2 j = h22(id + seed);
    float vv = clamp(v, 0.0, 1.0);
    if (h21(id + seed + 3.0) >= vv * 4.0) return 0.0;
    vec2 ctr = (id + 0.35 + 0.3 * j) * cell;
    float r = cell * sqrt(max(vv, 0.25) / 3.1416);
    return smoothstep(r + 0.55, r - 0.55, length(p - ctr)) * (0.88 + 0.24 * j.y);
  }
  // Thin horizontal strands: noise stretched along x, broken into fibers.
  float strands(vec2 p, vec2 scale, float lo) {
    float a = fbm(p / scale);
    float fib = vn(vec2(p.x / (scale.x * 0.09), p.y / (scale.y * 0.35)));
    return smoothstep(lo, lo + 0.18, a) * (0.45 + 0.55 * fib);
  }
  void main() {
    vec2 p = gl_FragCoord.xy;
    float S = uS;
    vec3 c = cNight;
    float cell = max(1.6, 1.9 * S);
    float hy = (p.y - uHor) / max(uRes.y - uHor, 1.0);
    vec2 dm = p - uMoon;
    float rm = length(dm) / uMR;
    if (p.y >= uHor) {
      // The sky: cobalt off the horizon, darkening upward, as stipple.
      float glow = 0.62 * exp(-hy * 3.2) + 0.05 * (1.0 - hy);
      vec3 sky = mix(cCobalt, mix(cCobalt, cLight, 0.22), exp(-hy * 14.0));
      c += sky * stip(p, cell, glow, 0.0);
      // The moon's halo: orange close in, pink further out, also as dots.
      float halo = exp(-max(rm - 1.0, 0.0) * 1.5);
      vec3 hc = mix(mix(cOrange, cYellow, 0.25), cPink, smoothstep(0.0, 2.5, rm - 1.0));
      c += hc * stip(p + 0.5 * cell, cell, halo * 0.42, 7.0) * uLift;
      // Cloud strands lit from below, thick near the moon's height, warm near it.
      float band = exp(-pow((p.y - uHor - 0.26 * uRes.y) / (0.11 * uRes.y), 2.0));
      vec2 drift = vec2(uT * 4.0 * S, 0.0);
      float cl = strands(p + drift, vec2(170.0, 6.0) * S, 0.56) * band * smoothstep(0.42, 0.7, p.x / uRes.x);
      float near = exp(-length(dm / vec2(5.0, 2.2)) / uMR);
      vec3 cc = mix(mix(cPink, cCobalt, 0.35), mix(cOrange, cYellow, 0.3), near);
      c += cc * cl * (0.12 + 0.9 * near) * (0.4 + 0.6 * uLift);
      // Stars, sparse and small, dimmer into the glow.
      vec2 sc = vec2(34.0 * S);
      vec2 sid = floor(p / sc);
      vec2 sj = h22(sid + 51.0);
      if (sj.x > 0.8) {
        float b = pow(h21(sid + 9.0), 5.0);
        float rad = (0.55 + 1.3 * b) * S;
        float d = length(p - (sid + 0.15 + 0.7 * sj) * sc);
        float tw = 0.75 + 0.25 * sin(uT * (1.3 + 2.0 * sj.y) + sj.x * 40.0);
        float k = floor(h21(sid + 4.0) * 3.0);
        vec3 sc3 = k < 1.0 ? cLight : (k < 2.0 ? mix(cLight, cCobalt, 0.35) : mix(cLight, cYellow, 0.4));
        c += sc3 * smoothstep(rad + 0.7, rad - 0.7, d) * (0.35 + 0.9 * b) * tw * smoothstep(0.05, 0.45, hy);
      }
      // The moon, warm and lower-red near the horizon, maria as soft noise, a crisp limb.
      if (rm < 1.02) {
        vec2 q = dm / uMR;
        float t = q.y * 0.5 + 0.5;
        vec3 m = mix(mix(cOrange, cPink, 0.28), cYellow, smoothstep(0.0, 0.55, t));
        m = mix(m, mix(cYellow, cLight, 0.55), smoothstep(0.5, 1.0, t));
        float mare = smoothstep(0.5, 0.72, fbm(q * 2.6 + vec2(3.1, 7.4)));
        m = mix(m, mix(cOrange, cYellow, 0.4), mare * 0.5);
        m *= 0.93 + 0.07 * vn(q * 34.0);
        m *= 0.8 + 0.2 * sqrt(max(0.0, 1.0 - dot(q, q)));
        // Extinction: the low limb, through more air, is redder and dimmer.
        float low = exp(-(p.y - uHor) / (0.35 * uMR));
        m = mix(m, mix(cOrange, cPink, 0.45) * 0.8, low * 0.55);
        m *= 0.45 + 0.55 * uLift;
        c = mix(c, m, smoothstep(uMR + 0.8, uMR - 0.8, length(dm)));
      }
      // The far headland, low on the left.
      float hx = p.x / uRes.x;
      float top = uHor + (26.0 * fbm(vec2(p.x / (160.0 * S), 2.0)) * max(0.0, 1.0 - hx / 0.47) + 4.0) * S;
      if (hx < 0.47 + 0.004 && p.y < top) c = cNight * 0.7;
    } else {
      // The water: the sky's glow and the halo come back as broken ripple strands.
      float d = (uHor - p.y) / max(uHor, 1.0);
      float z = 1.0 / (d + 0.035);
      float row = z * 7.0 + uT * 0.35;
      float rip = vn(vec2(p.x / ((14.0 + 130.0 * d) * S), row));
      float fib = vn(vec2(p.x / ((3.0 + 25.0 * d) * S), row * 3.1));
      float dash = smoothstep(0.55, 0.8, rip) * (0.5 + 0.5 * fib);
      float dx = (p.x - uMoon.x) / uRes.x;
      float warm = exp(-dx * dx / (0.012 + 0.05 * d));
      vec3 wc = mix(mix(cCobalt, cLight, 0.1), mix(cOrange, cPink, 0.4), warm * uLift);
      c += wc * dash * (0.75 * exp(-d * 2.6) + 0.05) * (0.6 + 0.7 * warm * uLift);
      // A slight cobalt deepening of the water itself, as stipple.
      c += cCobalt * 0.5 * stip(p, cell, 0.22 * exp(-d * 1.5), 21.0);
      // The headland's dark reflection.
      if (p.x / uRes.x < 0.47) c *= mix(0.55, 1.0, smoothstep(0.0, 0.06, d));
    }
    gl_FragColor = vec4(c, 1.0);
  }
`

const GLADE_VERT = /* glsl */ `
  ${COLOURS}
  ${LAYOUT}
  attribute vec4 aF; // depth 0-1, offset -1..1, width seed, hue seed
  attribute vec4 aP; // phase, frequency, sharpness, drift phase
  varying vec2 vUv;
  varying vec3 vCol;
  void main() {
    float d = aF.x;
    float hw = uMR * 0.32 + d * 0.21 * uRes.x;
    float x = uMoon.x + aF.y * hw + sin(uT * (0.5 + aP.y * 0.3) + aP.w) * (2.0 + 6.0 * d) * uS;
    float y = uHor * (1.0 - d) - 1.0;
    float w = (4.0 + aF.z * (10.0 + d * 60.0)) * uS;
    float h = (1.1 + d * 2.6) * uS;
    // Each fleck glitters on its own clock; a slow swell rolls toward the viewer over them.
    float f = 0.5 + 0.5 * sin(uT * aP.y * 6.2832 + aP.x);
    float glint = pow(f, aP.z);
    float swell = 0.65 + 0.35 * sin(y / (11.0 * uS) * (0.2 + 0.8 * d) + uT * 1.6 + aP.x * 0.3);
    float core = 1.0 - 0.65 * abs(aF.y);
    float a = (0.03 + 1.5 * glint) * swell * core * (1.0 - 0.4 * d) * uLift;
    vec3 col = aF.w < 0.68 ? cYellow : (aF.w < 0.86 ? cOrange : cPink);
    vCol = mix(col, vec3(1.0), glint * glint * 0.4) * a;
    vUv = position.xy;
    vec2 at = vec2(x, y) + position.xy * vec2(w, h) * 0.5;
    if (y < -8.0 || a < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    gl_Position = vec4(at / uRes * 2.0 - 1.0, 0.0, 1.0);
  }
`
const GLADE_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  varying vec3 vCol;
  void main() {
    float e = smoothstep(1.0, 0.45, abs(vUv.x)) * smoothstep(1.0, 0.2, abs(vUv.y));
    gl_FragColor = vec4(vCol * e, 1.0);
  }
`

const COMP_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uTex; uniform vec2 uRes; uniform vec4 uRects[3]; uniform float uCaps[3]; uniform float uPR;
  void main() {
    vec2 px = gl_FragCoord.xy;
    vec3 c = texture2D(uTex, px / uRes).rgb;
    vec3 l = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
    float L = dot(l, vec3(0.2126, 0.7152, 0.0722));
    float k = 1.0;
    for (int i = 0; i < 3; i++) {
      vec4 r = uRects[i];
      vec2 q = max(max(r.xy - px, px - r.zw), 0.0);
      float w = 1.0 - smoothstep(4.0 * uPR, 20.0 * uPR, length(q));
      float ki = L > uCaps[i] ? pow(uCaps[i] / L, 1.0 / 2.4) : 1.0;
      k = min(k, mix(1.0, ki, w));
    }
    gl_FragColor = vec4(c * k, 1.0);
  }
`
const CLIP_VERT = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }'

/** One full-screen triangle. */
function fullScreen(): BufferGeometry {
  const g = new BufferGeometry()
  g.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)
  )
  return g
}

const peak: SceneFactory = (ctx) => {
  const { renderer, palette } = ctx
  const hues = palette.hues
  let width = Math.max(1, ctx.width)
  let height = Math.max(1, ctx.height)
  const pr = (): number => renderer.getPixelRatio()

  const shared = {
    cNight: { value: display(hues.night) },
    cCobalt: { value: display(hues.cobalt) },
    cPink: { value: display(hues.pink) },
    cOrange: { value: display(hues.orange) },
    cYellow: { value: display(hues.yellow) },
    cLight: { value: display(hues.light) },
    uRes: { value: new Vector2() },
    uS: { value: 1 },
    uT: { value: 0 },
    uHor: { value: 0 },
    uMR: { value: 1 },
    uLift: { value: 0 },
    uMoon: { value: new Vector2() }
  }

  const skyGeo = fullScreen()
  const skyMat = new ShaderMaterial({
    uniforms: shared,
    vertexShader: CLIP_VERT,
    fragmentShader: SKY_FRAG,
    depthTest: false,
    depthWrite: false
  })
  const sky = new Mesh(skyGeo, skyMat)
  sky.frustumCulled = false

  // ---- the glade: seeded once, placed in the shader from the layout uniforms
  let seed = 61
  const rnd = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const aF = new Float32Array(FLECKS * 4)
  const aP = new Float32Array(FLECKS * 4)
  for (let i = 0; i < FLECKS; i++) {
    const r = rnd()
    aF.set([Math.pow(rnd(), 1.35) * 1.03, (r * 2 - 1) * Math.pow(rnd(), 0.55), rnd(), rnd()], i * 4)
    aP.set([rnd() * 6.2832, 0.25 + rnd() * 1.6, 2 + rnd() * 9, rnd() * 6.2832], i * 4)
  }
  const gladeGeo = new InstancedBufferGeometry()
  gladeGeo.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)
  )
  gladeGeo.setIndex([0, 1, 2, 0, 2, 3])
  gladeGeo.setAttribute('aF', new InstancedBufferAttribute(aF, 4))
  gladeGeo.setAttribute('aP', new InstancedBufferAttribute(aP, 4))
  gladeGeo.instanceCount = FLECKS
  const gladeMat = new ShaderMaterial({
    uniforms: shared,
    vertexShader: GLADE_VERT,
    fragmentShader: GLADE_FRAG,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: AdditiveBlending
  })
  const glade = new Mesh(gladeGeo, gladeMat)
  glade.frustumCulled = false

  const scene = new Scene()
  scene.add(sky, glade)
  const camera = new OrthographicCamera()

  // ---- composite: the art, capped right under each text line
  const rt = new WebGLRenderTarget(1, 1, { depthBuffer: false })
  const rects = SELECTORS.map(() => new Vector4(-1e4, -1e4, -1e4, -1e4))
  const caps = [capFor(palette.headline, 1), capFor(palette.text, 1), capFor(palette.text, 0.75)]
  const compGeo = fullScreen()
  const compMat = new ShaderMaterial({
    uniforms: {
      uTex: { value: rt.texture },
      uRes: { value: new Vector2() },
      uRects: { value: rects },
      uCaps: { value: caps },
      uPR: { value: 1 }
    },
    vertexShader: CLIP_VERT,
    fragmentShader: COMP_FRAG,
    depthTest: false,
    depthWrite: false
  })
  const comp = new Mesh(compGeo, compMat)
  comp.frustumCulled = false
  const compScene = new Scene()
  compScene.add(comp)

  const layout = (): void => {
    const w = Math.round(width * pr())
    const h = Math.round(height * pr())
    rt.setSize(w, h)
    shared.uRes.value.set(w, h)
    shared.uS.value = h / 900
    shared.uHor.value = 0.25 * h
    shared.uMR.value = 0.135 * h
    compMat.uniforms.uRes.value.set(w, h)
    compMat.uniforms.uPR.value = pr()
  }
  layout()

  // The text's own extent in device pixels (y up), so only the light right under the words is capped.
  const range = document.createRange()
  const measure = (): void => {
    const c = renderer.domElement.getBoundingClientRect()
    const sx = c.width > 0 ? (width / c.width) * pr() : 0
    const sy = c.height > 0 ? (height / c.height) * pr() : 0
    SELECTORS.forEach((sel, i) => {
      const el = document.querySelector(sel)
      if (el === null || sx === 0) {
        rects[i].set(-1e4, -1e4, -1e4, -1e4)
        return
      }
      range.selectNodeContents(el)
      const r = range.getBoundingClientRect()
      rects[i].set(
        (r.left - c.left) * sx,
        (c.bottom - r.bottom) * sy,
        (r.right - c.left) * sx,
        (c.bottom - r.top) * sy
      )
    })
  }

  /** How far risen, 0 (only the crown above the water) to 1 (the hold), from the scene clock. */
  const riseAt = (ms: number): number => {
    const x = clamp01(ms / SETTLED_MS)
    return x * x * (3 - 2 * x)
  }
  let skipFrom: number | null = null
  let skipRise = 0
  let lastT = 0

  const draw = (t: number, rise: number): void => {
    const w = shared.uRes.value.x
    const mr = shared.uMR.value
    const hor = shared.uHor.value
    // Up from the water through the intro, then a very slow climb through the hold.
    const hold = 0.22 * (1 - Math.exp(-Math.max(0, t - SETTLED_MS) / 60000))
    shared.uMoon.value.set(0.78 * w, hor + mr * (-0.72 + 0.85 * rise + hold))
    shared.uLift.value = 0.35 + 0.65 * rise
    shared.uT.value = t / 1000
    measure()
    const prev = renderer.getRenderTarget()
    renderer.setRenderTarget(rt)
    renderer.render(scene, camera)
    renderer.setRenderTarget(prev)
    renderer.render(compScene, camera)
  }

  return {
    introMs: INTRO_MS,
    frame: (t) => {
      lastT = t
      let rise = riseAt(t)
      if (skipFrom !== null)
        rise = skipRise + (1 - skipRise) * easeOut((t - skipFrom) / SKIP_EASE_MS)
      draw(t, rise)
    },
    still: () => draw(SETTLED_MS + 6000, 1),
    skipIntro: () => {
      if (skipFrom !== null) return
      skipFrom = lastT
      skipRise = riseAt(lastT)
    },
    resize: (w, h) => {
      width = Math.max(1, w)
      height = Math.max(1, h)
      layout()
    },
    dispose: () => {
      skyGeo.dispose()
      skyMat.dispose()
      gladeGeo.dispose()
      gladeMat.dispose()
      compGeo.dispose()
      compMat.dispose()
      rt.dispose()
    }
  }
}

export default peak
