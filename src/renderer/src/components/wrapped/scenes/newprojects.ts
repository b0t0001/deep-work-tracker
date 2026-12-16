/**
 * `newprojects`: a sky lantern release at night, after Pingxi. One lit paper
 * lantern for each new project, sized by its hours (the biggest near and
 * orange), named underneath, released one at a time biggest first with each
 * name following its own lantern up; behind them hundreds of far lanterns rising as
 * specks, and a warm haze of lit dust coming up from below.
 *
 * Everything is drawn in screen pixels by three shaders, so the paper's ribs,
 * fibres and the flame in the open bottom are real detail at the renderer's
 * resolution, never a stretched raster:
 * - one `Points` of dust: the haze, and each hero lantern's glow, as dots lit
 *   by the lanterns near them - light is dots, never a smooth wash;
 * - one instanced draw for every lantern, far to near, premultiplied so the
 *   paper occludes what is behind it while its tight glow adds;
 * - the labels are DOM text over the canvas, so they are set exactly like the
 *   slide's own words rather than rasterised into the scene.
 *
 * The hero lanterns' motion is computed on the CPU (at most forty) and handed
 * to all three shaders as uniforms, so the dust round a lantern cannot drift
 * away from it. Behind each line of the slide's text, every fragment's
 * luminance is capped at what 4.5:1 allows, measured on the text's own extent,
 * so nothing but the light directly under the words is touched.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  AdditiveBlending,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  Points,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector4
} from 'three'
import { hazeBand, lanternLayout, MAX_LANTERNS, type Lantern } from '@shared/wrappedScenes/lanterns'
import { TEXT_LINES, capFor, display, lineRects, placeRects } from '../contrast'
import { rng } from '../sceneKitA'
import type { SceneContext, WrappedScene } from '../scene'

const INTRO_MS = 2600
const STILL_MS = 9000
/** Seconds between one lantern's release and the next, at most... */
const RELEASE_STEP = 0.9
/** ...and the whole release, first to last, never takes longer than this. */
const RELEASE_S = 6.5
/** An intro cut short eases to rest over this long rather than snapping. */
const SKIP_S = 0.35
const FAR = 260
const MID = 22
/**
 * The haze: fewer, bigger, more deliberate motes rather than a fog of small
 * ones. It was 16,000 at 1.4-3.2 px and read as too many dots; a quarter of
 * them, a little wider, keeps the glitter and loses the fog. Wider still (to
 * 5.4 px) turned the warm band along the bottom into confetti, which reads as
 * more of them rather than fewer.
 */
const HAZE = 4000
const LABEL_PX = 15
const LABEL_LINE = 21
/** When the labels begin to fade in, in s: after every transition has finished. */
const LABEL_AT = 2
const SELECTORS = TEXT_LINES
/*
 * How the budget under a line of text is split between the three things that
 * write there. The night itself is one of them: #0b0c10 is 0.19 of the grey
 * the orange headline can sit on, and it is under every lantern edge and
 * every mote, so it gets its share before the art does.
 */
const LANTERN_SHARE = '0.66'
const DUST_SHARE = '0.15'
/** Back, the count and Next sit over the warmest, densest haze, so they are capped too. */
const FOOT = '.wrapped__foot > *'
const CAPPED = SELECTORS.length + 3

const COMMON = /* glsl */ `
  uniform float uT, uPR, uScale, uN;
  uniform vec2 uSize;
  uniform vec4 uHero[${MAX_LANTERNS}];
  uniform vec4 uHeroB[${MAX_LANTERNS}];
  uniform float uLabelW[${MAX_LANTERNS}];
  uniform vec3 uHues[3];
  uniform vec3 uLight, uCobalt;
`
const CAP = /* glsl */ `
  uniform vec4 uRects[${SELECTORS.length + 3}]; uniform float uCaps[${SELECTORS.length + 3}];
  /*
   * This pass's share is its slice of the budget **in output space**, where the
   * passes actually add up - not a fraction of the cap's luminance. The two
   * are not the same thing and the difference was the failure: the lanterns
   * held a luminance of cap and the haze half of it, which sums to 0.37 of
   * full white and reads as 0.107 luminance, three times the cap, because
   * luminance is a 2.2 power of what the passes sum. A pass held to cap times
   * share to the 2.2 writes that share of the cap's own grey, so the shares
   * add to one and the sum lands on the cap.
   */
  vec3 capText(vec3 c, float share){
    float L = dot(pow(max(c, 0.0), vec3(2.2)), vec3(0.2126, 0.7152, 0.0722));
    float k = 1.0;
    for (int i = 0; i < ${SELECTORS.length + 3}; i++) {
      vec4 r = uRects[i];
      vec2 q = max(max(r.xy - gl_FragCoord.xy, gl_FragCoord.xy - r.zw), 0.0);
      float w = 1.0 - smoothstep(3.0 * uPR, 18.0 * uPR, length(q));
      float cap = uCaps[i] * pow(share, 2.2);
      float ki = L > cap ? pow(cap / L, 1.0 / 2.2) : 1.0;
      k = min(k, mix(1.0, ki, w));
    }
    return c * k;
  }
`
const NOISE = /* glsl */ `
  float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vn(vec2 p){
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
  }
`

const LANTERN_VERT = /* glsl */ `
  ${COMMON}
  attribute vec4 aA; // x, y (fractions), height (px at 900), hero index or -1
  attribute vec4 aB; // rise px/s, seed, depth 0 near - 1 far, hue
  varying vec2 vBody, vQuad; varying float vHpx; varying vec3 vHue; varying float vSeed, vFlick, vSpin, vDepth, vElev, vAlpha, vSmall;
  void main(){
    float seed = aB.y;
    vec2 P; float H; float tilt; float spin; float flick; float alpha = 1.0;
    if (aA.w >= 0.0) {
      int hi = int(aA.w + 0.5);
      vec4 h = uHero[hi]; vec4 b = uHeroB[hi];
      P = h.xy; H = h.z; tilt = b.x; spin = b.y; flick = b.z; alpha = b.w;
    } else {
      H = aA.z * uScale;
      float span = uSize.y + 3.0 * H + 40.0;
      P = vec2(aA.x * uSize.x + sin(uT * 0.37 + seed * 40.0) * 0.15 * H,
               mod(aA.y * span + uT * aB.x * uScale, span) - 1.5 * H - 20.0);
      tilt = 0.05 * sin(uT * 0.5 + seed * 17.0);
      spin = uT * 0.2 * (fract(seed * 7.0) - 0.5) + seed * 20.0;
      flick = 0.93 + 0.05 * sin(uT * 8.3 + seed * 61.0) + 0.03 * sin(uT * 17.1 + seed * 13.0);
    }
    float small = 1.0 - smoothstep(6.0, 34.0, H);
    float qs = mix(1.0, 2.6, small);
    vec2 local = vec2(position.x * 0.62 * qs, 0.45 + position.y * 0.8 * qs);
    vec2 off = local * H;
    float c = cos(tilt), s = sin(tilt);
    off = vec2(c * off.x - s * off.y, s * off.x + c * off.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(P + off, 0.0, 1.0);
    vQuad = position.xy; vBody = local; vHpx = H * uPR; vHue = uHues[int(aB.w + 0.5)]; vSeed = seed; vFlick = flick;
    vSpin = spin; vDepth = aB.z; vElev = clamp(P.y / uSize.y, 0.0, 1.0); vAlpha = alpha; vSmall = small;
  }
`

const LANTERN_FRAG = /* glsl */ `
  ${COMMON}
  ${CAP}
  ${NOISE}
  varying vec2 vBody, vQuad; varying float vHpx; varying vec3 vHue; varying float vSeed, vFlick, vSpin, vDepth, vElev, vAlpha, vSmall;
  void main(){
    vec2 p = vBody;
    float aa = 1.0 / vHpx;
    // The paper body: wider at the top, a little bowed, a domed crown.
    float hw = mix(0.33, 0.41, smoothstep(-0.05, 1.0, p.y)) + 0.012 * sin(clamp(p.y, 0.0, 1.0) * 3.1416);
    float sx = clamp(p.x / hw, -1.0, 1.0);
    float cz = sqrt(max(0.0, 1.0 - sx * sx));
    // Seen from below: the higher a lantern, the more of its open bottom shows.
    float ry = mix(0.05, 0.085, vElev);
    float dSide = hw - abs(p.x);
    float dTop = 1.0 + 0.045 * cz * cz - p.y;
    float dBot = p.y + ry * cz;
    float r = 0.1;
    float sd = min(r - length(max(vec2(r) - vec2(dSide, dTop), 0.0)), dBot);
    vec2 eq = vec2(p.x / 0.33, p.y / ry);
    float e = dot(eq, eq);
    float sdE = (1.0 - sqrt(e)) * ry;
    float sil = max(sd, sdE);
    float cov = clamp(sil / aa + 0.5, 0.0, 1.0);
    float inOpen = clamp(sdE / aa + 0.5, 0.0, 1.0);
    float detail = smoothstep(16.0, 70.0, vHpx);

    vec3 hue = vHue;
    vec3 hot = mix(hue, uLight, 0.72);
    vec3 deep = hue * vec3(0.62, 0.36, 0.34);

    // Light through the paper, from the flame low inside: hottest just above the rim.
    vec2 f = vec2(0.0, 0.06);
    float dist = length((p - f) * vec2(1.25, 1.0));
    float I = (0.34 + 1.5 * exp(-dist * 2.1)) * vFlick;
    I *= mix(0.58, 1.0, cz);
    // Paper: mottled pulp and long fibres.
    float theta = asin(sx);
    float mot = vn(vec2(theta * 7.0 + vSeed * 31.0, p.y * 5.0));
    float fib = vn(vec2(theta * 60.0 + vSeed * 17.0, p.y * 3.0 + theta * 9.0)) * vn(vec2(theta * 22.0, p.y * 40.0 + vSeed));
    I *= mix(1.0, 0.86 + 0.2 * mot + 0.12 * fib, detail);
    // Ribs: eight paper panels round the frame, turning slowly with the lantern.
    float panel = 6.2832 / 8.0;
    float dp = abs(fract((theta + vSpin) / panel + 0.5) - 0.5) * panel;
    float px = dp * hw * vHpx * max(cz, 0.05);
    I *= 1.0 - 0.42 * (1.0 - smoothstep(0.35, 1.3, px)) * detail * cz;
    // The sheet join across the middle and the doubled crown.
    I *= 1.0 - 0.25 * (1.0 - smoothstep(0.3, 1.2, abs(p.y - 0.6) * vHpx)) * detail;
    I *= mix(1.0, 0.78, smoothstep(0.88, 0.95, p.y) * detail);

    vec3 col = mix(deep, hue, smoothstep(0.22, 0.75, I));
    col = mix(col, hot, smoothstep(0.8, 1.45, I));

    // The open bottom: the lit inside, the flame on its wire cross, the bamboo hoop.
    vec3 inner = mix(hot, uLight, 0.35) * (0.92 + 0.08 * vFlick);
    float fl = 0.9 + 0.25 * (vFlick - 0.93) * 6.0;
    vec2 fq = (p - vec2(0.0, 0.005)) / (vec2(0.07, 0.05) * fl);
    float flame = exp(-dot(fq, fq) * 1.4);
    inner = mix(inner, vec3(1.0), flame);
    float wire = (1.0 - smoothstep(0.3, 1.0, abs(p.y) * vHpx)) * (1.0 - flame) * detail;
    inner = mix(inner, hue * 0.55, wire * 0.6);
    float rim = (1.0 - smoothstep(0.4, 1.4, abs(sdE) * vHpx)) * detail;
    col = mix(col, inner, inOpen);
    col = mix(col, deep * 0.7, rim * 0.8);

    // A tight glow of the lantern's own light; the wide one is the lit dust.
    float o = max(-sil, 0.0);
    vec3 halo = hue * exp(-o * mix(18.0, 5.0, vSmall)) * mix(0.32, 0.8, vSmall)
              + hot * exp(-length(p * vec2(1.0, 1.4)) * mix(10.0, 3.5, vSmall)) * mix(0.18, 0.5, vSmall);
    halo *= (1.0 - smoothstep(0.55, 1.0, abs(vQuad.x))) * (1.0 - smoothstep(0.55, 1.0, abs(vQuad.y)));
    float fade = mix(1.0, 0.42, vDepth) * vAlpha;
    vec3 rgb = (col * cov + halo * vFlick * (1.0 - cov)) * fade;
    gl_FragColor = vec4(capText(rgb, ${LANTERN_SHARE}), cov * vAlpha * 0.96);
  }
`

const DUST_VERT = /* glsl */ `
  ${COMMON}
  attribute vec4 aP; // a, b, size px, hero index, or -1 for the haze
  attribute vec4 aQ; // seed, speed, mix, phase
  varying vec3 vCol;
  void main(){
    float seed = aQ.x;
    vec2 pos; vec3 col; float size = aP.z;
    float tw = 0.75 + 0.25 * sin(uT * (1.0 + seed * 3.0) + seed * 50.0);
    if (aP.w >= 0.0) {
      // Dust round one lantern, drifting up through its light.
      int hi = int(aP.w + 0.5);
      vec4 h = uHero[hi]; vec4 b = uHeroB[hi];
      float ang = aP.x * 6.2832 + uT * 0.04 * (seed - 0.5);
      float lift = fract(aQ.w + uT * aQ.y * 0.012);
      vec2 rel = vec2(cos(ang) * aP.y * 1.1, sin(ang) * aP.y * 0.9 + 0.45 + (lift - 0.5) * 0.5);
      pos = h.xy + rel * h.z;
      float d = length((rel - vec2(0.0, 0.4)) * vec2(1.0, 0.9));
      float edge = smoothstep(0.0, 0.15, lift) * smoothstep(1.0, 0.85, lift);
      col = mix(uHues[int(h.w + 0.5)], mix(uHues[1], uLight, 0.4), 0.45 * aQ.z);
      col *= 0.9 * exp(-d * d * 2.2) * b.z * b.w * tw * edge;
    } else {
      // The haze: warm from below, fading up into the night.
      float band = mix(0.22, 1.0, pow(aQ.w, 2.2));
      float yy = fract(aP.y + uT * aQ.y * uScale / (uSize.y * band)) * band;
      pos = vec2(aP.x * uSize.x + sin(uT * 0.2 + seed * 30.0) * 6.0, yy * uSize.y);
      col = mix(uHues[0], uHues[2], max(step(0.62, fract(seed * 7.3)), smoothstep(0.25, 0.6, yy)));
      col = mix(col, mix(uHues[1], uLight, 0.3), (1.0 - smoothstep(0.0, 0.08, yy)) * 0.5);
      col = mix(col, uCobalt, smoothstep(0.5, 1.0, yy) * 0.6);
      float low = 1.0 - smoothstep(0.0, 0.42, yy);
      col *= (0.04 + 0.3 * pow(1.0 - yy, 2.0) + 0.75 * low) * tw;
      size *= 1.0 + 0.8 * low;
      // Lit by every hero lantern near it.
      for (int i = 0; i < ${MAX_LANTERNS}; i++) {
        if (float(i) >= uN) break;
        vec4 h = uHero[i];
        vec2 d = (pos - h.xy - vec2(0.0, 0.45 * h.z)) / (h.z * 1.9);
        col += uHues[int(h.w + 0.5)] * exp(-dot(d, d)) * 0.55 * uHeroB[i].w * tw;
      }
      col *= smoothstep(0.0, 0.03, yy) * smoothstep(band, band - 0.1, yy);
    }
    // The haze thins under each lantern's name, so the label reads over the glitter.
    for (int i = 0; i < ${MAX_LANTERNS}; i++) {
      if (float(i) >= uN) break;
      if (uLabelW[i] <= 0.0 || uHero[i].z < 52.0) continue;
      vec2 c = vec2(uHero[i].x, uHero[i].y - 0.09 * uHero[i].z - 21.0);
      vec2 q = max(abs(pos - c) - vec2(uLabelW[i] * 0.5, 11.0), 0.0);
      col *= mix(0.25, 1.0, smoothstep(0.0, 14.0, length(q)));
    }
    vCol = col;
    gl_PointSize = size * uPR;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 0.0, 1.0);
  }
`

const DUST_FRAG = /* glsl */ `
  ${COMMON}
  ${CAP}
  varying vec3 vCol;
  void main(){
    float a = 1.0 - smoothstep(0.25, 1.0, length(gl_PointCoord * 2.0 - 1.0));
    if (a < 0.003) discard;
    gl_FragColor = vec4(capText(vCol * a, ${DUST_SHARE}), 1.0);
  }
`

const quadGeometry = (geo: BufferGeometry): void => {
  geo.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)
  )
  geo.setIndex([0, 1, 2, 0, 2, 3])
}

export default function newProjects(ctx: SceneContext): WrappedScene {
  const { renderer, palette, slide } = ctx
  let width = ctx.width
  let height = ctx.height
  const hues = palette.hues
  const rows = slide.chart?.kind === 'grid' ? slide.chart.rows : []
  const count = parseInt(slide.headline.replace(/[^0-9]/g, ''), 10)
  let lanterns: Lantern[] = lanternLayout(rows, count, width / height, ctx.textBox, rng(41))
  const n = lanterns.length
  const rand = rng(7)

  // ---- uniforms shared by every material
  const hero = Array.from({ length: MAX_LANTERNS }, () => new Vector4(-1e4, -1e4, 1, 0))
  const heroB = Array.from({ length: MAX_LANTERNS }, () => new Vector4(0, 0, 1, 0))
  const rects = Array.from({ length: CAPPED }, () => new Vector4(-1e4, -1e4, -1e4, -1e4))
  const foot = capFor(palette.text, 0.6)
  const caps = [
    capFor(palette.headline, 1),
    capFor(palette.text, 1),
    capFor(palette.text, 0.75),
    foot,
    foot,
    foot
  ]
  const size = new Vector2(width, height)
  /** Each hero's label width in px, 0 for none: the haze thins under it. */
  const labelW = new Array<number>(MAX_LANTERNS).fill(0)
  const shared = {
    uT: { value: 0 },
    uPR: { value: renderer.getPixelRatio() },
    uScale: { value: height / 900 },
    uN: { value: n },
    uSize: { value: size },
    uHero: { value: hero },
    uHeroB: { value: heroB },
    uLabelW: { value: labelW },
    uHues: { value: [display(hues.orange), display(hues.yellow), display(hues.pink)] },
    uLight: { value: display(hues.light) },
    uCobalt: { value: display(hues.cobalt) },
    uRects: { value: rects },
    uCaps: { value: caps }
  }

  // ---- per-hero motion constants
  /*
   * One at a time, biggest first (`lanternLayout` sorts by hours): each is lit
   * and rising before the next appears - *"the laterns should appear 1 by 1
   * instead of all a time"* (12/16/2026). The step shrinks with the count so
   * the release still ends within the hold; later lanterns arrive after the
   * text, which waits only for INTRO_MS. A skip brings the rest in at once.
   */
  const step = Math.min(RELEASE_STEP, RELEASE_S / Math.max(1, n - 1))
  const motion = lanterns.map((_, i) => ({
    delay: i * step + rand() * 0.1 * step,
    dur: 1.7 + rand() * 0.5,
    rise: 1.5 + rand() * 2 + i * 0.2,
    ph: rand() * 6.28,
    dir: rand() < 0.5 ? -1 : 1
  }))

  // ---- the lanterns: far, then mid, then the heroes, drawn back to front
  type Inst = { a: number[]; b: number[] }
  const insts: Inst[] = []
  const pickHue = (): number => {
    const r = rand()
    return r < 0.62 ? 0 : r < 0.84 ? 1 : 2
  }
  for (let i = 0; i < FAR; i++) {
    const h = 3 + Math.pow(rand(), 1.6) * 10
    insts.push({
      a: [rand(), rand(), h, -1],
      b: [4 + h * 0.5 + rand() * 3, rand(), 1 - h / 30, pickHue()]
    })
  }
  for (let i = 0; i < MID; i++) {
    const h = 15 + rand() * 30
    const x = rand() < 0.55 ? 0.28 + rand() * 0.34 : rand()
    insts.push({
      a: [x, rand(), h, -1],
      b: [8 + h * 0.3 + rand() * 6, rand(), 0.62 - h / 100, pickHue()]
    })
  }
  insts.sort((p, q) => p.a[2] - q.a[2])
  for (let i = n - 1; i >= 0; i--)
    insts.push({ a: [0, 0, 0, i], b: [0, rand(), 0, lanterns[i].hue] })
  const lGeo = new InstancedBufferGeometry()
  quadGeometry(lGeo)
  lGeo.setAttribute(
    'aA',
    new InstancedBufferAttribute(new Float32Array(insts.flatMap((p) => p.a)), 4)
  )
  lGeo.setAttribute(
    'aB',
    new InstancedBufferAttribute(new Float32Array(insts.flatMap((p) => p.b)), 4)
  )
  lGeo.instanceCount = insts.length
  const lMat = new ShaderMaterial({
    uniforms: shared,
    vertexShader: LANTERN_VERT,
    fragmentShader: LANTERN_FRAG,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor
  })
  const lMesh = new Mesh(lGeo, lMat)
  lMesh.frustumCulled = false
  lMesh.renderOrder = 1

  // ---- dust: the haze, and each hero's lit cloud
  const dust = (count: number, fill: (i: number) => [number[], number[]]): BufferGeometry => {
    const p = new Float32Array(count * 4)
    const q = new Float32Array(count * 4)
    for (let i = 0; i < count; i++) {
      const [a, b] = fill(i)
      p.set(a, i * 4)
      q.set(b, i * 4)
    }
    const geo = new BufferGeometry()
    geo.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3))
    geo.setAttribute('aP', new BufferAttribute(p, 4))
    geo.setAttribute('aQ', new BufferAttribute(q, 4))
    return geo
  }
  const weights = lanterns.map((l) => l.h * l.h)
  const wsum = weights.reduce((s, w) => s + w, 0)
  const perHero = n > 0 ? 1750 : 0
  const owner = (i: number): number => {
    let x = (i / perHero) * wsum
    for (let k = 0; k < n; k++) if ((x -= weights[k]) < 0) return k
    return n - 1
  }
  const gauss = (): number => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(6.2832 * rand())
  const hazeGeo = dust(HAZE + perHero, (i) =>
    i < HAZE
      ? // aQ.w is the band: how high up the frame this mote may drift. It is
        // thinned toward the floor, and unevenly - see `hazeBand`.
        ((x) => [
          [x, rand(), 1.8 + rand() * 2.0, -1],
          [rand(), 3 + rand() * 9, rand(), hazeBand(x, rand(), rand())]
        ])(rand())
      : [
          [rand(), Math.abs(gauss()) * 0.62, 1.3 + rand() * 1.3, owner(i - HAZE)],
          [rand(), 0.4 + rand(), rand(), rand()]
        ]
  )
  const dMat = new ShaderMaterial({
    uniforms: shared,
    vertexShader: DUST_VERT,
    fragmentShader: DUST_FRAG,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: AdditiveBlending
  })
  const haze = new Points(hazeGeo, dMat)
  haze.frustumCulled = false
  haze.renderOrder = 0

  // ---- labels: DOM text over the canvas, so the type is the app's own
  /*
   * An atlas drawn into the scene measured as sharp as the DOM in a capture,
   * but on screen it was not: canvas text is greyscale-antialiased while the
   * slide's own words get the system's text rendering, and any resampling of
   * the canvas softens it further. Spans in the stage host share the slide's
   * font and rendering exactly.
   */
  const labelled = lanterns.map((l, i) => ({ l, i })).filter(({ l }) => l.label !== '')
  const host = renderer.domElement.parentElement
  const tags = labelled.map(({ l, i }) => {
    const el = document.createElement('span')
    el.textContent = l.label
    Object.assign(el.style, {
      position: 'absolute',
      left: '0',
      top: '0',
      fontSize: `${LABEL_PX}px`,
      fontWeight: '600',
      lineHeight: `${LABEL_LINE}px`,
      color: palette.text,
      whiteSpace: 'nowrap',
      pointerEvents: 'none',
      opacity: '0'
    })
    host?.appendChild(el)
    return { el, i, w: 0 }
  })
  /*
   * DOM text cannot warp with the picture, so the labels show only while the
   * scene is drawn to the hold's target. Transitions (at most 1.8 s) draw a
   * scene to their own targets, so the target in use once LABEL_AT has passed
   * is the hold's, and any other target later means the slide is leaving.
   */
  let holdTarget: unknown = undefined
  const placeLabels = (t: number, fade: number): void => {
    const target = renderer.getRenderTarget()
    if (holdTarget === undefined && t >= LABEL_AT) holdTarget = target
    const shown = target === holdTarget
    const dpr = window.devicePixelRatio || 1
    const snap = (v: number): number => Math.round(v * dpr) / dpr
    for (const tag of tags) {
      if (tag.w === 0) {
        tag.w = tag.el.getBoundingClientRect().width
        labelW[tag.i] = tag.w
      }
      const h = hero[tag.i]
      const x = snap(h.x - tag.w / 2)
      const y = snap(height - (h.y - 0.09 * h.z - 10))
      const a = shown ? fade * heroB[tag.i].w * Math.min(1, Math.max(0, (h.z - 52) / 12)) : 0
      // 2D and on whole device pixels: translate3d would promote each label to its own
      // layer, rasterised once and resampled at fractional offsets, which is blur.
      tag.el.style.transform = `translate(${x}px, ${y}px)`
      tag.el.style.opacity = a >= 0.999 ? '' : a.toFixed(3)
    }
  }
  document.fonts?.ready
    .then(() => {
      for (const tag of tags) tag.w = 0
    })
    .catch(() => {})

  /*
   * The night sky, painted rather than left to the stage's clear.
   *
   * Nothing else in this scene writes the background: the lanterns' alpha is
   * only their own coverage and the dust is additive, so empty sky was whatever
   * the renderer cleared the target to - and `setClearColor(new Color(hex))`
   * puts the *linear* components in the target, where the finish pass copies
   * them straight out. Night came out as RGB (1,1,1) instead of (11,12,16).
   * Every other slide happens to paint its own ground through `display()`,
   * which is the conversion a target needs; this one now does the same.
   */
  const skyGeo = new BufferGeometry()
  quadGeometry(skyGeo)
  const skyMat = new ShaderMaterial({
    uniforms: { uSky: { value: display(palette.background) } },
    vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform vec3 uSky; void main(){ gl_FragColor = vec4(uSky, 1.0); }',
    depthTest: false,
    depthWrite: false
  })
  const sky = new Mesh(skyGeo, skyMat)
  sky.frustumCulled = false
  sky.renderOrder = -1

  const scene = new Scene()
  scene.add(sky, haze, lMesh)
  const camera = new OrthographicCamera(0, width, height, 0, -1, 1)

  // ---- the text's own extent, so only the light right under the words is capped
  const measure = (): void => {
    const feet = document.querySelectorAll(FOOT)
    const foot = [0, 1, 2].map((k) => feet[k]?.getBoundingClientRect() ?? null)
    placeRects(renderer, width, height, [...lineRects(), ...foot], rects)
  }

  /** Set by still(): everything at rest at once. */
  let settled = false
  /** When skipIntro was asked, in s; the intro then eases out over SKIP_S. */
  let skipAt = -1
  let lastT = 0
  const finish = (natural: number, t: number): number => {
    if (settled) return 1
    if (skipAt < 0) return natural
    const k = Math.min(1, Math.max(0, (t - skipAt) / SKIP_S))
    return natural + (1 - natural) * k * k * (3 - 2 * k)
  }
  const place = (ms: number): void => {
    const t = ms / 1000
    lastT = t
    shared.uT.value = t
    shared.uScale.value = height / 900
    lanterns.forEach((l, i) => {
      const m = motion[i]
      const H = l.h * height
      const prog = finish(Math.min(1, Math.max(0, (t - m.delay) / m.dur)), t)
      const e = 1 - Math.pow(1 - prog, 3)
      const hold = Math.max(0, t - INTRO_MS / 1000)
      const rise = m.rise * (height / 900) * 40 * (1 - Math.exp(-hold / 40))
      hero[i].set(
        l.x * width + 0.03 * H * Math.sin(t * 0.45 + m.ph) + 3 * Math.sin(t * 0.23 + m.ph * 2),
        l.y * height - (1 - e) * (0.42 * height + H) + rise,
        H,
        l.hue
      )
      const flick =
        0.93 +
        0.04 * Math.sin(t * 9.1 + m.ph) +
        0.03 * Math.sin(t * 15.7 + m.ph * 2.3) +
        0.02 * Math.sin(t * 27.3 + m.ph * 5.1)
      heroB[i].set(
        0.035 * Math.sin(t * 0.5 + m.ph),
        t * 0.08 * m.dir + m.ph,
        flick,
        Math.min(1, prog / 0.25)
      )
    })
    measure()
    renderer.render(scene, camera)
    // A skip eases the labels in from when it was asked, never before LABEL_AT.
    const from = skipAt < 0 ? LABEL_AT : Math.max(LABEL_AT, skipAt)
    const fade = settled ? 1 : Math.min(1, Math.max(0, (t - from) / (skipAt < 0 ? 0.8 : SKIP_S)))
    placeLabels(t, fade)
  }

  return {
    introMs: INTRO_MS,
    frame: place,
    still: () => {
      settled = true
      place(STILL_MS)
    },
    resize(w, h) {
      width = w
      height = h
      size.set(w, h)
      camera.right = w
      camera.top = h
      camera.updateProjectionMatrix()
      shared.uPR.value = renderer.getPixelRatio()
      // same seed, same order: the sky keeps its shape, refitted to the new aspect
      lanterns = lanternLayout(rows, count, w / h, ctx.textBox, rng(41))
    },
    skipIntro() {
      if (skipAt < 0) skipAt = lastT
    },
    dispose() {
      lGeo.dispose()
      lMat.dispose()
      hazeGeo.dispose()
      dMat.dispose()
      skyGeo.dispose()
      skyMat.dispose()
      for (const tag of tags) tag.el.remove()
    }
  }
}
