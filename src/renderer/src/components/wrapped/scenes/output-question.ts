/**
 * Questions: question marks falling through space, each flipping over into a
 * tick as it lands on a floor of faint scan dots, then fading into the field.
 *
 * One mark per question while the year had few enough, otherwise each stands
 * for several (`markPlan`). The fall, the flip and the fade are worked out in
 * the vertex shader from the time, so the CPU only sets uniforms and turns
 * the camera. Two draws: the marks, and the floor.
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
import {
  aimStretched,
  ATLAS_UV,
  glyphAtlas,
  hashSeed,
  nearestHue,
  openX,
  rng,
  stage
} from '../sceneKitA'

const CAP = 420
const FIELD = 15
const TOP = 16
/** Seconds from appearing at the top to landing. */
const FALL_S = 4.2
const CYCLE_S = 7.5
/** The still is drawn at 5.2 s: the gold mark has just landed and flipped then. */
const STILL_S = 5.2
const HERO_ANGLE = STILL_S * 0.06 + 0.4
const HERO_AT = [
  Math.sin(HERO_ANGLE) * 7 + Math.cos(HERO_ANGLE) * 3,
  0,
  Math.cos(HERO_ANGLE) * 7 - Math.sin(HERO_ANGLE) * 3
]
const HERO_PHASE = (((FALL_S + 0.55 - STILL_S) % CYCLE_S) + CYCLE_S) % CYCLE_S

const MARK_VERT = `
attribute vec4 mark;
attribute vec3 color;
uniform float uTime;
uniform float uScale;
varying vec3 vColor;
varying float vAlpha;
varying float vFlip;
varying float vTick;
varying float vHero;
void main() {
  vHero = mark.w;
  // mark: x = phase offset, y = spin rate, z = size, w = colour pick (unused here)
  float local = mod(uTime + mark.x, ${CYCLE_S.toFixed(1)});
  float fall = clamp(local / ${FALL_S.toFixed(1)}, 0.0, 1.0);
  // Gravity from a standing start, eased so the arrival is a real landing.
  float y = ${TOP.toFixed(1)} - ${TOP.toFixed(1)} * fall * fall;
  float landed = local - ${FALL_S.toFixed(1)};
  // A quick flip once it lands: cos goes 1 -> -1, so the face turns edge-on and back.
  float flip = clamp(landed / 0.45, 0.0, 1.0);
  float angle = flip * 3.14159;
  vFlip = landed < 0.0 ? cos(local * mark.y) * 0.35 + 0.65 : abs(cos(angle));
  vTick = step(0.5, flip);
  float bounce = landed > 0.0 ? abs(sin(min(landed, 0.45) * 7.0)) * 0.6 * (1.0 - flip) : 0.0;
  vec3 p = vec3(position.x, y + bounce + 0.4, position.z);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = max(0.5, -mv.z);
  float fadeIn = smoothstep(0.0, 0.6, local);
  float fadeOut = 1.0 - smoothstep(${(CYCLE_S - 1.6).toFixed(1)}, ${CYCLE_S.toFixed(1)}, local);
  float fog = 1.0 - smoothstep(18.0, 46.0, depth);
  vAlpha = fadeIn * fadeOut * fog;
  vColor = color;
  float pop = landed > 0.0 ? 1.0 + 0.35 * exp(-landed * 5.0) * vTick : 1.0;
  gl_PointSize = clamp(mark.z * pop * uScale / depth, 0.0, 180.0);
  gl_Position = projectionMatrix * mv;
}
`

const MARK_FRAG = `
${ATLAS_UV}
uniform sampler2D uAtlas;
uniform vec3 uTickColor;
uniform vec3 uHero;
varying float vHero;
varying vec3 vColor;
varying float vAlpha;
varying float vFlip;
varying float vTick;
void main() {
  if (vAlpha < 0.01) discard;
  // The flip: the glyph squeezed horizontally by the cosine of its turn.
  vec2 pc = gl_PointCoord;
  pc.x = (pc.x - 0.5) / max(vFlip, 0.04) + 0.5;
  if (pc.x < 0.0 || pc.x > 1.0) discard;
  float a = texture2D(uAtlas, atlasUv(vTick, pc, 2.0)).a * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(mix(mix(vColor, uTickColor, vTick), uHero, vHero), a);
  #include <colorspace_fragment>
}
`

const FLOOR_VERT = `
uniform float uScale;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float depth = max(0.5, -mv.z);
  float r = length(position.xz) / ${(FIELD * 1.6).toFixed(1)};
  vAlpha = (1.0 - smoothstep(0.55, 1.0, r)) * (1.0 - smoothstep(20.0, 48.0, depth));
  gl_PointSize = clamp(0.09 * uScale / depth, 1.5, 6.0);
  gl_Position = projectionMatrix * mv;
}
`
const FLOOR_FRAG = `
uniform vec3 uColor;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  float a = (1.0 - smoothstep(0.55, 1.0, r)) * vAlpha * 0.55;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}
`

function makeFactory(unitKey: string): SceneFactory {
  return (context) => {
    const s = stage(context)
    const { dark, hues, ink } = s.tones
    const out = unitOutput(context.rows, unitKey)
    const plan = markPlan(out.quantity, CAP)
    const count = Math.max(60, plan.marks)
    const random = rng(hashSeed(`${unitKey} ${context.year}`))

    // Index 0 is the question, 1 the tick, drawn by hand so no font is needed for it.
    const atlas = glyphAtlas(
      ['?', '✓'],
      `800 44px Archivo, "Segoe UI", sans-serif`,
      64,
      true,
      (g, ch, x, y, cell) => {
        if (ch !== '✓') return false
        g.lineWidth = cell * 0.13
        g.lineCap = 'round'
        g.lineJoin = 'round'
        g.beginPath()
        g.moveTo(x + cell * 0.26, y + cell * 0.53)
        g.lineTo(x + cell * 0.43, y + cell * 0.7)
        g.lineTo(x + cell * 0.75, y + cell * 0.32)
        g.stroke()
        return true
      }
    )
    s.track(atlas.texture)

    const tick = nearestHue(context.palette, 125, '#7cf05a')
    const tickTone = dark ? tick : tick.clone().lerp(ink, 0.55)
    // Keep the marks themselves off the tick's green, so the flip reads as a change.
    const marks = hues.filter(
      (c) =>
        Math.abs(c.r - tickTone.r) + Math.abs(c.g - tickTone.g) + Math.abs(c.b - tickTone.b) > 0.15
    )
    const palette = marks.length > 0 ? marks : hues

    const position = new Float32Array(count * 3)
    const mark = new Float32Array(count * 4)
    const color = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      // Uniform over a disc, so the field has no corners.
      const r = Math.sqrt(random()) * FIELD
      const a = random() * Math.PI * 2
      // Mark 0 is the hero: gold, larger, landing in front of where the
      // camera stands at the still, and right of centre, clear of the text veil.
      const hero = i === 0
      position.set(hero ? HERO_AT : [Math.cos(a) * r, 0, Math.sin(a) * r], i * 3)
      mark.set(
        [
          hero ? HERO_PHASE : random() * CYCLE_S,
          2.2,
          hero ? 2.3 : 0.9 + random() * 0.7,
          hero ? 1 : 0
        ],
        i * 4
      )
      const c = palette[Math.floor(random() * palette.length)]
      color.set([c.r, c.g, c.b], i * 3)
    }
    const geo = s.track(new BufferGeometry())
    geo.setAttribute('position', new BufferAttribute(position, 3))
    geo.setAttribute('mark', new BufferAttribute(mark, 4))
    geo.setAttribute('color', new BufferAttribute(color, 3))
    const blending = dark ? AdditiveBlending : NormalBlending
    const mat = s.track(
      new ShaderMaterial({
        vertexShader: MARK_VERT,
        fragmentShader: MARK_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uScale: { value: s.pointScale() },
          uAtlas: { value: atlas.texture },
          uTickColor: { value: tickTone },
          uHero: { value: new Color(HERO_GOLD) }
        },
        transparent: true,
        depthWrite: false,
        blending
      })
    )
    const points = new Points(geo, mat)
    points.frustumCulled = false

    // The floor: a square grid of scan dots, faded at the rim.
    const step = 0.55
    const side = Math.floor((FIELD * 1.6 * 2) / step)
    const floorPos = new Float32Array(side * side * 3)
    for (let i = 0; i < side; i++)
      for (let j = 0; j < side; j++)
        floorPos.set([(i - side / 2) * step, 0, (j - side / 2) * step], (i * side + j) * 3)
    const floorGeo = s.track(new BufferGeometry())
    floorGeo.setAttribute('position', new BufferAttribute(floorPos, 3))
    const floorMat = s.track(
      new ShaderMaterial({
        vertexShader: FLOOR_VERT,
        fragmentShader: FLOOR_FRAG,
        uniforms: { uScale: { value: s.pointScale() }, uColor: { value: tickTone } },
        transparent: true,
        depthWrite: false,
        blending
      })
    )
    const floor = new Points(floorGeo, floorMat)
    floor.frustumCulled = false
    s.scene.add(floor, points)

    // The field sits to the side of the text, and the camera circles it slowly.
    const box = context.textBox
    const open = 0.5 + (openX(box) - 0.5) * 0.8
    const draw = (t: number): void => {
      const sec = t / 1000
      mat.uniforms.uTime.value = sec
      const a = sec * 0.06 + 0.4 // HERO_ANGLE assumes this orbit
      s.camera.position.set(Math.sin(a) * 30, 13 + Math.sin(sec * 0.2) * 1.2, Math.cos(a) * 30)
      s.camera.lookAt(0, 4.5, 0)
      aimStretched(s.camera, open)
      s.render()
    }

    return {
      introMs: 0,
      frame: draw,
      still: () => draw(STILL_S * 1000),
      resize: (w, h) => {
        s.resize(w, h)
        mat.uniforms.uScale.value = s.pointScale()
        floorMat.uniforms.uScale.value = s.pointScale()
      },
      skipIntro: () => {},
      dispose: s.dispose
    }
  }
}

export const questionScene = makeFactory

export default makeFactory('question')
