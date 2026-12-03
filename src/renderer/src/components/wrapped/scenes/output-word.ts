/**
 * Words: the year's writing as Matrix rain, in depth.
 *
 * *"the background should turn into like matrix-like falling text"*. Each
 * column spells one of the year's real task names that were measured in words,
 * top to bottom, written out by a bright head falling down it; the biggest
 * pieces of writing get the most columns. The camera drifts forward through
 * the columns, so near ones stream past and far ones fade into the fill.
 *
 * One `Points` draw for every glyph; the fall, the flight and the flicker are
 * all in the vertex shader, so a frame costs the CPU a few uniforms.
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
import { unitOutput } from '@shared/wrappedScenes/output'
import type { SceneFactory } from '../scene'
import { HERO_GOLD } from '../look'
import {
  aimStretched,
  ATLAS_UV,
  glyphAtlas,
  HASH,
  hashSeed,
  nearestHue,
  openX,
  rng,
  stage
} from '../sceneKitA'

const COLUMNS = 280
const HERO_COLUMNS = 12
const ROWS = 34
const ROW_GAP = 0.62
const SPAN = 52
const FLIGHT = 1.6
/** The Matrix's own half-width katakana, for the glyphs that flicker. */
const FLICKER = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ012345789'

const VERT = `
${HASH}
attribute float glyph;
attribute vec3 color;
attribute vec3 fall;
uniform float uTime;
uniform float uScale;
uniform float uFlickBase;
uniform float uFlickN;
varying vec3 vColor;
varying float vAlpha;
varying float vGlyph;
varying float vHead;
void main() {
  float z = mod(position.z + uTime * ${FLIGHT.toFixed(2)}, ${SPAN.toFixed(1)}) - ${SPAN.toFixed(1)};
  float row = position.y;
  float trail = fall.z;
  float head = mod(fall.y + uTime * fall.x, ${ROWS.toFixed(1)} + trail * 1.7);
  float d = head - row;
  float lit = d < 0.0 ? 0.0 : 0.08 + 0.92 * exp(-d / trail * 2.4);
  lit *= step(d, trail * 1.7);
  vHead = 1.0 - smoothstep(0.0, 1.5, d);
  float tick = floor(uTime * 6.0 + fall.y * 3.0);
  float h = hash11(row * 17.13 + position.x * 31.7 + tick);
  vGlyph = (h > 0.94 && d > 1.5) ? uFlickBase + floor(hash11(h * 91.7) * uFlickN) : glyph;
  // Each column hangs at its own height, so the tops do not line up.
  float y = ${(ROWS * ROW_GAP * 0.5).toFixed(2)} - row * ${ROW_GAP.toFixed(2)} + mod(position.z * 7.31, 9.0) - 2.0;
  vec4 mv = modelViewMatrix * vec4(position.x, y, z, 1.0);
  float depth = max(0.2, -mv.z);
  float fog = smoothstep(${SPAN.toFixed(1)}, ${(SPAN * 0.62).toFixed(1)}, depth) * smoothstep(2.5, 7.0, depth);
  vAlpha = glyph < 0.0 ? 0.0 : lit * fog;
  vColor = color;
  gl_PointSize = clamp(0.95 * uScale / depth, 0.0, 100.0);
  gl_Position = projectionMatrix * mv;
}
`

const FRAG = `
${ATLAS_UV}
uniform sampler2D uAtlas;
uniform float uCols;
varying vec3 vColor;
varying float vAlpha;
varying float vGlyph;
varying float vHead;
void main() {
  if (vAlpha < 0.01) discard;
  float a = texture2D(uAtlas, atlasUv(vGlyph, gl_PointCoord, uCols)).a * vAlpha;
  if (a < 0.01) discard;
  // The head burns near white in its column's own colour.
  gl_FragColor = vec4(mix(vColor, vec3(1.0), vHead * 0.7), a);
  #include <colorspace_fragment>
}
`

const factory: SceneFactory = (context) => {
  const s = stage(context)
  const { dark, ink, hues } = s.tones
  const out = unitOutput(context.rows, 'word')
  const names = out.tasks.length > 0 ? out.tasks.slice(0, 48) : [{ task: 'words', quantity: 1 }]
  const random = rng(hashSeed(`word ${context.year}`))

  const chars = new Set<string>()
  for (const n of names) for (const ch of n.task) if (ch.trim() !== '') chars.add(ch)
  const glyphs = [...chars].slice(0, 220).concat([...FLICKER])
  const atlas = glyphAtlas(
    glyphs,
    `600 40px "Cascadia Mono", Consolas, "MS Gothic", monospace`,
    64,
    true
  )
  s.track(atlas.texture)

  // Bigger pieces of writing get more columns, but not all of them.
  const weights = names.map((n) => Math.sqrt(n.quantity))
  const sum = weights.reduce((a, b) => a + b, 0)
  const pick = (): string => {
    let r = random() * sum
    for (let i = 0; i < names.length; i++) {
      r -= weights[i]
      if (r <= 0) return names[i].task
    }
    return names[0].task
  }
  const green = nearestHue(context.palette, 130, '#39ff7f')
  const gold = new Color(HERO_GOLD)
  const greenTone = dark ? green : green.clone().lerp(ink, 0.55)

  const n = COLUMNS * ROWS
  const position = new Float32Array(n * 3)
  const glyph = new Float32Array(n)
  const color = new Float32Array(n * 3)
  const fall = new Float32Array(n * 3)
  for (let c = 0; c < COLUMNS; c++) {
    // The year's biggest piece of writing has its own columns, in the hero's gold.
    const hero = c < HERO_COLUMNS
    const text = `${hero ? names[0].task : pick()}  `
    const start = Math.floor(random() * text.length)
    const z = random() * SPAN
    // The gold columns run down the middle of the view, which `aim` puts beside the text.
    const x = hero ? (random() * 2 - 1) * 3.5 : (random() * 2 - 1) * 21
    const tint = hero
      ? gold
      : random() < 0.72
        ? greenTone
        : hues[Math.floor(random() * hues.length)]
    const speed = 5 + random() * 9
    const phase = random() * 60
    const trail = 7 + random() * 12
    for (let r = 0; r < ROWS; r++) {
      const i = c * ROWS + r
      position.set([x, r, z], i * 3)
      const ch = text[(start + r) % text.length]
      glyph[i] = ch.trim() === '' ? -1 : (atlas.index.get(ch) ?? -1)
      color.set([tint.r, tint.g, tint.b], i * 3)
      fall.set([speed, phase, trail], i * 3)
    }
  }
  const geo = s.track(new BufferGeometry())
  geo.setAttribute('position', new BufferAttribute(position, 3))
  geo.setAttribute('glyph', new BufferAttribute(glyph, 1))
  geo.setAttribute('color', new BufferAttribute(color, 3))
  geo.setAttribute('fall', new BufferAttribute(fall, 3))

  const mat = s.track(
    new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTime: { value: 0 },
        uScale: { value: s.pointScale() },
        uAtlas: { value: atlas.texture },
        uCols: { value: atlas.cols },
        uFlickBase: { value: glyphs.length - FLICKER.length },
        uFlickN: { value: FLICKER.length }
      },
      transparent: true,
      depthWrite: false,
      blending: dark ? AdditiveBlending : NormalBlending
    })
  )
  const points = new Points(geo, mat)
  points.frustumCulled = false
  s.scene.add(points)

  const open = 0.5 + (openX(context.textBox) - 0.5) * 0.7
  const draw = (t: number): void => {
    const sec = t / 1000
    mat.uniforms.uTime.value = sec
    // A slow sway, as if the camera were drifting rather than on rails.
    s.camera.position.set(Math.sin(sec * 0.13) * 1.2, Math.sin(sec * 0.09) * 0.6, 0)
    s.camera.rotation.set(
      0.05 + Math.sin(sec * 0.11) * 0.03,
      Math.sin(sec * 0.07) * 0.08,
      Math.sin(sec * 0.05) * 0.02
    )
    aimStretched(s.camera, open)
    s.render()
  }

  return {
    introMs: 0,
    frame: draw,
    still: () => draw(9000),
    resize: (w, h) => {
      s.resize(w, h)
      mat.uniforms.uScale.value = s.pointScale()
    },
    skipIntro: () => {},
    dispose: s.dispose
  }
}

export default factory
