/**
 * `output`: the Matrix digital rain in 3D, made of the year's own task words.
 *
 * One scene serves every unit: it only takes that unit's task names for its
 * letters. Columns of glyphs fall while a white-hot cursor types its way down
 * each; the camera looks slightly up into the volume and flies forward forever.
 *
 * One instanced draw: fall, flight, flicker and fades all live in the vertex
 * shader, so a frame costs the CPU a few uniforms. The rain is drawn to its
 * own target and composited; behind each text line the displayed luminance is
 * capped at exactly what 4.5:1 allows, inside a tight soft margin around the
 * line, and untouched elsewhere. Capping the sum (not each glyph) makes the
 * figure exact however many glyphs overlap.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  CanvasTexture,
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NoColorSpace,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector4,
  WebGLRenderTarget
} from 'three'
import { unitOutput } from '@shared/wrappedScenes/output'
import { rainWords } from '@shared/wrappedScenes/outputRain'
import type { SceneContext, WrappedScene } from '../scene'

const COLUMNS = 1000
const ROWS = 64
const SPAN = 90
const ROW_GAP = 1.06
/** The camera's opening burst eases into the cruise over this long. */
const INTRO_S = 4.2
/** Where still() freezes the clock: past the burst, mid-rain. */
const STILL_S = 9
const CELL = 192
const ATLAS_COLS = 16
const MAX_CHARS = 128
/** Text lines as fractions of the text box's height: headline, caption, detail. */
const LINES = [
  { from: 0, to: 0.62 },
  { from: 0.62, to: 0.86 },
  { from: 0.86, to: 1 }
]

const rgb = (hex: string): [number, number, number] => {
  // parse the sRGB hex itself: Color holds linear components, which lin() would linearize twice
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const lin = (v: number): number => {
  v /= 255
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}
const lum = (c: number[]): number => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])
const contrast = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

/** The brightest grey a line of this colour can sit on and still reach 4.5:1, less a hair. */
function capFor(hex: string, opacity: number): number {
  const fg = rgb(hex)
  let lo = 0
  let hi = 255
  for (let i = 0; i < 20; i++) {
    const g = (lo + hi) / 2
    const tx = fg.map((v) => v * opacity + g * (1 - opacity))
    if (contrast(lum(tx), lum([g, g, g])) >= 4.5) lo = g
    else hi = g
  }
  return lum([lo, lo, lo]) * 0.8 // the shader's 2.2 power reads dark greys a touch low
}

const ease = (x: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3)

const VERT = /* glsl */ `
  attribute vec3 iPos; attribute float iGlyph; attribute vec4 iFall; attribute float iTint;
  uniform float uTime, uFlight, uNChars;
  uniform vec3 uCyan, uPink, uCobalt, uWhite;
  varying vec2 vUv; varying vec3 vCol; varying float vGlyph; varying float vHalo; varying vec3 vHaloC;
  float h11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
  void main(){
    vGlyph = -1.0; vCol = vec3(0.0); vHalo = 0.0; vHaloC = vec3(0.0); vUv = position.xy + 0.5;
    float hr = (uTime - iFall.y) * iFall.x;
    float head = hr < 0.0 ? -1e4 : mod(hr, iFall.w);
    float r = float(gl_InstanceID % ${ROWS});
    float d = floor(head) - r;
    float trail = iFall.z;
    float lit = 0.0;
    if (d >= 0.0 && d <= trail) {
      float k = d / trail;
      lit = mix(1.0, 0.6, pow(k, 0.8));
      lit *= 1.0 - smoothstep(0.82, 1.0, k);
    } else if (d > trail && d < trail + 14.0 && h11(r * 7.7 + iPos.x * 3.1) > 0.8) {
      lit = 0.09;
    }
    float tick = floor(uTime * 7.0 + h11(r + iPos.z) * 7.0);
    float hs = h11(r * 13.1 + iPos.x * 17.3 + tick * 1.37);
    float g = iGlyph;
    if (g >= 0.0 && hs > 0.93 && d > 0.5) g = floor(h11(hs * 91.7) * uNChars);
    float z = -mod(iPos.z - uFlight, ${SPAN.toFixed(1)}) - 2.0;
    vec4 mv = modelViewMatrix * vec4(iPos.x, iPos.y, z, 1.0);
    float depth = -mv.z;
    float isHead = d >= 0.0 && d < 1.0 ? 1.0 : 0.0;
    float headFlick = 0.85 + 0.15 * h11(floor(uTime * 24.0) + iPos.x);
    vec3 hueC = iTint > 0.5 ? uPink : uCyan;
    vec3 tailC = iTint > 0.5 ? mix(uPink, uCobalt, 0.55) : uCobalt;
    float kk = clamp(d / max(trail, 1.0), 0.0, 1.0);
    vec3 col = mix(hueC, tailC, smoothstep(0.6, 1.0, kk));
    col = mix(col, mix(hueC, uWhite, 0.55), 1.0 - smoothstep(0.0, 3.0, d));
    col = mix(col, uWhite, isHead);
    float fogF = smoothstep(${(SPAN - 2).toFixed(1)}, 8.0, depth);
    float nearF = smoothstep(3.5, 9.0, depth);
    col = mix(col, uCobalt * 0.8, (1.0 - isHead) * smoothstep(${(SPAN * 0.4).toFixed(1)}, ${(SPAN * 0.9).toFixed(1)}, depth) * 0.35);
    float a = lit * fogF * nearF * (isHead > 0.5 ? 1.6 * headFlick : 1.25);
    vec4 clip = projectionMatrix * (mv + vec4(position.xy * (1.0 + isHead * 0.9), 0.0, 0.0));
    if (g < 0.0 || a < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vGlyph = g; vCol = col * a; vHalo = isHead; vHaloC = hueC * a;
    vUv = (position.xy * (1.0 + isHead * 0.9)) + 0.5;
    gl_Position = clip;
  }`

const FRAG = /* glsl */ `
  uniform sampler2D uAtlas; uniform float uCols, uRowsA;
  varying vec2 vUv; varying vec3 vCol; varying float vGlyph; varying float vHalo; varying vec3 vHaloC;
  void main(){
    if (vGlyph < 0.0) discard;
    vec2 uv = vHalo > 0.5 ? (vUv - 0.5) * 1.9 + 0.5 : vUv;
    float m = 0.0;
    if (all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0)))) {
      vec2 cell = vec2(mod(vGlyph, uCols), floor(vGlyph / uCols));
      vec2 auv = (cell + vec2(uv.x, 1.0 - uv.y)) / vec2(uCols, uRowsA);
      m = texture2D(uAtlas, vec2(auv.x, 1.0 - auv.y)).a;
    }
    float halo = vHalo * exp(-dot(vUv - 0.5, vUv - 0.5) * 12.0) * 0.45;
    vec3 c = vCol * m + vHaloC * halo;
    if (max(c.r, max(c.g, c.b)) < 0.002) discard;
    gl_FragColor = vec4(c, 1.0);
  }`

const COMP_FRAG = /* glsl */ `
  uniform sampler2D uRain; uniform vec4 uRects[3]; uniform float uCaps[3]; uniform vec2 uSize;
  varying vec2 vUv;
  void main(){
    vec3 c = texture2D(uRain, vUv).rgb;
    vec2 px = vec2(vUv.x, 1.0 - vUv.y) * uSize;
    float L = dot(pow(c, vec3(2.2)), vec3(0.2126, 0.7152, 0.0722));
    float k = 1.0;
    for (int i = 0; i < 3; i++) {
      vec4 r = uRects[i];
      vec2 q = max(max(r.xy - px, px - r.zw), 0.0);
      float w = 1.0 - smoothstep(3.0, 18.0, length(q));
      float ki = L > uCaps[i] ? pow(uCaps[i] / L, 1.0 / 2.2) : 1.0;
      k = min(k, mix(1.0, ki, w));
    }
    gl_FragColor = vec4(c * k, 1.0);
  }`

export default function output(ctx: SceneContext): WrappedScene {
  const { renderer, palette } = ctx
  let width = ctx.width
  let height = ctx.height

  const found = rainWords(
    unitOutput(ctx.rows, ctx.slide.unitKey ?? '').tasks,
    ctx.slide.caption,
    ctx.slide.unitKey ?? ''
  )
  const words = found.length > 0 ? found : ['write']
  const chars = [...new Set(words.join(''))].slice(0, MAX_CHARS)
  const atlasRows = Math.max(1, Math.ceil(chars.length / ATLAS_COLS))

  // ---- glyph atlas, redrawn once if Archivo was not ready yet
  const ac = document.createElement('canvas')
  ac.width = CELL * ATLAS_COLS
  ac.height = CELL * atlasRows
  const atlas = new CanvasTexture(ac)
  atlas.generateMipmaps = true
  atlas.minFilter = LinearMipmapLinearFilter
  atlas.magFilter = LinearFilter
  atlas.colorSpace = NoColorSpace
  atlas.anisotropy = renderer.capabilities.getMaxAnisotropy()
  const paintAtlas = (): void => {
    const ax = ac.getContext('2d')
    if (ax === null) return
    ax.clearRect(0, 0, ac.width, ac.height)
    ax.fillStyle = '#fff'
    ax.textAlign = 'center'
    ax.textBaseline = 'middle'
    ax.font = '700 138px Archivo, system-ui, sans-serif'
    chars.forEach((c, i) =>
      ax.fillText(c, ((i % ATLAS_COLS) + 0.5) * CELL, (Math.floor(i / ATLAS_COLS) + 0.54) * CELL)
    )
    atlas.needsUpdate = true
  }
  paintAtlas()
  let alive = true
  document.fonts
    ?.load('700 96px Archivo')
    .then(() => {
      if (alive) paintAtlas()
    })
    .catch(() => {})

  // ---- one instance per glyph slot
  let seed = 1013904223
  const rnd = (): number => {
    seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9) | 0
    return (seed >>> 0) / 4294967296
  }
  const N = COLUMNS * ROWS
  const aPos = new Float32Array(N * 3)
  const aGlyph = new Float32Array(N)
  const aFall = new Float32Array(N * 4)
  const aTint = new Float32Array(N)
  for (let c = 0; c < COLUMNS; c++) {
    // a phrase of whole words, as the prototype's task names were: a lone short word plus
    // its gap is mostly empty cells, which is what thinned the rain
    let text = ''
    for (let n = 0; n < 4 && text.length < 14; n++)
      text += (n > 0 ? ' ' : '') + words[Math.floor(rnd() * words.length)]
    text += '  '
    const start = Math.floor(rnd() * text.length)
    const z = rnd() * SPAN
    const x = -55 + rnd() * 110
    const yTop = 18 + rnd() * 30
    const tint = rnd() < 0.74 ? 0 : 1
    const speed = 5.5 + rnd() * 8
    const delay = rnd() * 2.6
    const trail = 9 + rnd() * 16
    const period = ROWS + trail + 4 + rnd() * 30
    for (let r = 0; r < ROWS; r++) {
      const i = c * ROWS + r
      aPos.set([x, yTop - r * ROW_GAP, z], i * 3)
      const ch = text[(start + r) % text.length]
      aGlyph[i] = ch === ' ' ? -1 : chars.indexOf(ch)
      aFall.set([speed, delay, trail, period], i * 4)
      aTint[i] = tint
    }
  }
  const geo = new InstancedBufferGeometry()
  geo.setAttribute(
    'position',
    new BufferAttribute(
      new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]),
      3
    )
  )
  geo.setIndex([0, 1, 2, 0, 2, 3])
  geo.setAttribute('iPos', new InstancedBufferAttribute(aPos, 3))
  geo.setAttribute('iGlyph', new InstancedBufferAttribute(aGlyph, 1))
  geo.setAttribute('iFall', new InstancedBufferAttribute(aFall, 4))
  geo.setAttribute('iTint', new InstancedBufferAttribute(aTint, 1))
  geo.instanceCount = N

  const hues = palette.hues
  const mat = new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFlight: { value: 0 },
      uAtlas: { value: atlas },
      uCols: { value: ATLAS_COLS },
      uRowsA: { value: atlasRows },
      uNChars: { value: chars.length },
      uCyan: { value: new Color(hues.cyan) },
      uPink: { value: new Color(hues.pink) },
      uCobalt: { value: new Color(hues.cobalt) },
      uWhite: { value: new Color('#ffffff') }
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: AdditiveBlending
  })
  const mesh = new Mesh(geo, mat)
  mesh.frustumCulled = false
  const scene = new Scene()
  scene.background = new Color(palette.background)
  scene.add(mesh)
  const camera = new PerspectiveCamera(52, width / height, 0.1, 200)
  camera.rotation.order = 'YXZ'

  // ---- composite: the rain, capped behind each text line
  const pr = (): number => renderer.getPixelRatio()
  const rt = new WebGLRenderTarget(Math.round(width * pr()), Math.round(height * pr()), {
    depthBuffer: false
  })
  const rects = LINES.map(() => new Vector4(-1e4, -1e4, -1e4, -1e4))
  const caps = [capFor(palette.headline, 1), capFor(palette.text, 1), capFor(palette.text, 0.75)]
  const size = new Vector2(width, height)
  const comp = new ShaderMaterial({
    uniforms: {
      uRain: { value: rt.texture },
      uRects: { value: rects },
      uCaps: { value: caps },
      uSize: { value: size }
    },
    vertexShader:
      'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: COMP_FRAG,
    depthTest: false,
    depthWrite: false
  })
  const quadGeo = new PlaneGeometry(2, 2)
  const quad = new Mesh(quadGeo, comp)
  quad.frustumCulled = false
  const compScene = new Scene()
  compScene.add(quad)
  const compCam = new OrthographicCamera()

  const layout = (): void => {
    const b = ctx.textBox
    const l = b.left * width
    const r = b.right * width
    const top = b.top * height
    const h = (b.bottom - b.top) * height
    LINES.forEach((ln, i) => rects[i].set(l, top + ln.from * h, r, top + ln.to * h))
    size.set(width, height)
  }
  layout()

  let skipped = false
  const draw = (t: number): void => {
    const e = skipped ? 1 : ease(t / INTRO_S)
    mat.uniforms.uTime.value = t
    // cruise forever; the burst eases into it so the speed never steps
    mat.uniforms.uFlight.value = t * 7.0 + 12 * e
    camera.position.set(Math.sin(t * 0.11), -2 + Math.sin(t * 0.08) * 0.5, 0)
    camera.rotation.set(
      0.62 - 0.4 * e + Math.sin(t * 0.09) * 0.025,
      -0.18 + 0.12 * e + Math.sin(t * 0.06) * 0.04,
      0.05 * (1 - e) + Math.sin(t * 0.05) * 0.012
    )
    const prev = renderer.getRenderTarget()
    renderer.setRenderTarget(rt)
    renderer.render(scene, camera)
    renderer.setRenderTarget(prev)
    renderer.render(compScene, compCam)
  }

  return {
    introMs: 0, // the type is on screen from the first frame; only the camera has a burst
    frame: (ms) => draw(ms / 1000),
    still: () => draw(STILL_S),
    resize(w, h) {
      width = w
      height = h
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      rt.setSize(Math.round(w * pr()), Math.round(h * pr()))
      layout()
    },
    skipIntro() {
      skipped = true
    },
    dispose() {
      alive = false
      geo.dispose()
      mat.dispose()
      atlas.dispose()
      rt.dispose()
      comp.dispose()
      quadGeo.dispose()
    }
  }
}
