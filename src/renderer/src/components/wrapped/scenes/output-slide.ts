/**
 * Slides (and pages, from `output-page.ts`): the year's work as a deck of
 * cards fanned out in perspective, turning like a hand being shuffled, each
 * card rising out of the fan as it passes the top so its title can be read.
 *
 * Every card is a real task from the year measured in the unit - its name is
 * printed on the face - and the biggest tasks get more cards. One instanced
 * draw for the whole deck; the CPU poses thirty matrices a frame.
 */
import {
  CanvasTexture,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  Object3D,
  PlaneGeometry,
  ShaderMaterial,
  SRGBColorSpace,
  Color
} from 'three'
import { unitOutput } from '@shared/wrappedScenes/output'
import type { SceneFactory } from '../scene'
import { HERO_GOLD } from '../look'
import { aimStretched, hashSeed, openX, rng, smooth, stage } from '../sceneKitA'

const CARDS = 30
const RADIUS = 5.6
const TURN = 0.022

interface Look {
  /** Card size in world units. */
  w: number
  h: number
  /** Face texture size in pixels. */
  px: number
  py: number
  drawFace: (g: CanvasRenderingContext2D, title: string, accent: string, i: number) => void
}

const css = (c: Color): string => `#${c.getHexString()}`

function wrapLines(
  g: CanvasRenderingContext2D,
  text: string,
  width: number,
  max: number
): string[] {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let line = ''
  for (const w of words) {
    const next = line === '' ? w : `${line} ${w}`
    if (g.measureText(next).width > width && line !== '') {
      lines.push(line)
      line = w
    } else line = next
  }
  if (line !== '') lines.push(line)
  return lines.slice(0, max)
}

const SLIDE: Look = {
  w: 3.6,
  h: 2.025,
  px: 384,
  py: 216,
  drawFace: (g, title, accent, i) => {
    g.fillStyle = '#f7f7fa'
    g.fillRect(0, 0, 384, 216)
    g.fillStyle = accent
    g.fillRect(0, 0, 10, 216)
    g.fillStyle = '#14161a'
    g.font = '700 26px Archivo, "Segoe UI", sans-serif'
    const lines = wrapLines(g, title, 330, 2)
    lines.forEach((l, k) => g.fillText(l, 30, 50 + k * 30))
    const top = 60 + lines.length * 30
    g.fillStyle = '#c9ccd4'
    for (let k = 0; k < 3; k++) {
      g.beginPath()
      g.arc(36, top + k * 26, 4, 0, Math.PI * 2)
      g.fill()
      g.fillRect(48, top - 4 + k * 26, 120 + ((i * 37 + k * 53) % 90), 8)
    }
    // A small chart, because a deck always has one.
    g.fillStyle = accent
    for (let k = 0; k < 4; k++) {
      const hgt = 18 + ((i * 29 + k * 41) % 50)
      g.fillRect(270 + k * 22, 190 - hgt, 14, hgt)
    }
  }
}

const PAGE: Look = {
  w: 2.3,
  h: 3.05,
  px: 240,
  py: 318,
  drawFace: (g, title, accent, i) => {
    g.fillStyle = '#fbf8f1'
    g.fillRect(0, 0, 240, 318)
    g.fillStyle = '#14161a'
    g.font = '700 19px Archivo, "Segoe UI", sans-serif'
    const lines = wrapLines(g, title, 196, 2)
    lines.forEach((l, k) => g.fillText(l, 22, 40 + k * 23))
    g.fillStyle = accent
    g.fillRect(22, 48 + (lines.length - 1) * 23, 46, 4)
    g.fillStyle = '#cfcabd'
    let y = 74 + lines.length * 23
    for (let k = 0; y < 286; k++, y += 15) {
      const short = k % 7 === 6
      g.fillRect(22, y, short ? 90 + ((i * 13 + k) % 60) : 196 - ((i * 7 + k * 11) % 24), 6)
    }
    g.fillStyle = '#8a8578'
    g.font = '600 12px Archivo, "Segoe UI", sans-serif'
    g.fillText(String(i + 1), 112, 306)
  }
}

const VERT = `
attribute float face;
attribute vec3 back;
uniform float uCols;
uniform float uRows;
varying vec2 vUv;
varying vec3 vBack;
varying float vShade;
void main() {
  vec2 cell = vec2(mod(face, uCols), floor(face / uCols));
  vUv = vec2((cell.x + uv.x) / uCols, 1.0 - (cell.y + 1.0 - uv.y) / uRows);
  vBack = back;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vec3 n = normalize(normalMatrix * mat3(instanceMatrix) * vec3(0.0, 0.0, 1.0));
  // Light from above the camera: a card turned away goes a little darker.
  vShade = 0.72 + 0.28 * abs(dot(n, normalize(vec3(0.2, 0.5, 1.0))));
  gl_Position = projectionMatrix * mv;
}
`

const FRAG = `
uniform sampler2D uFaces;
varying vec2 vUv;
varying vec3 vBack;
varying float vShade;
void main() {
  vec3 c;
  if (gl_FrontFacing) {
    c = texture2D(uFaces, vUv).rgb;
  } else {
    // The back: the card's colour with a fine diagonal weave.
    vec2 p = gl_FragCoord.xy * 0.18;
    float weave = 0.5 + 0.5 * sin(p.x + p.y) * sin(p.x - p.y);
    c = vBack * (0.82 + 0.18 * weave);
  }
  gl_FragColor = vec4(c * vShade, 1.0);
  #include <colorspace_fragment>
}
`

/** A soft shadow under each card, offset down and away, so the fan stands off the fill. */
const SHADOW_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position * 1.06, 1.0);
  mv.xy += vec2(0.22, -0.34);
  mv.z -= 0.15;
  gl_Position = projectionMatrix * mv;
}
`
const SHADOW_FRAG = `
varying vec2 vUv;
void main() {
  vec2 e = min(vUv, 1.0 - vUv);
  float a = 0.3 * smoothstep(0.0, 0.08, e.x) * smoothstep(0.0, 0.08, e.y);
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}
`

export function deckScene(unitKey: string, look: Look): SceneFactory {
  return (context) => {
    const s = stage(context, 0.88)
    // The cards are paper, their own surface, so they take the spectrum as it is.
    const { hues } = s.tones
    const gold = new Color(HERO_GOLD)
    const out = unitOutput(context.rows, unitKey)
    const titles = out.tasks.length > 0 ? out.tasks.map((t) => t.task) : [`${unitKey}s`]
    const random = rng(hashSeed(`${unitKey} deck ${context.year}`))

    // The deck: the biggest tasks first, then round again, so a big year's
    // headline work turns up more than once.
    const faces = Math.min(CARDS, titles.length)
    const cols = Math.ceil(Math.sqrt(faces * (look.py / look.px)))
    const rows = Math.ceil(faces / cols)
    const canvas = document.createElement('canvas')
    canvas.width = cols * look.px
    canvas.height = rows * look.py
    const g = canvas.getContext('2d')
    if (g !== null) {
      for (let i = 0; i < faces; i++) {
        g.save()
        g.translate((i % cols) * look.px, Math.floor(i / cols) * look.py)
        g.beginPath()
        g.rect(0, 0, look.px, look.py)
        g.clip()
        // The top task's card carries the hero's gold.
        look.drawFace(g, titles[i], css(i === 0 ? gold : hues[i % hues.length]), i)
        g.restore()
      }
    }
    const texture = s.track(new CanvasTexture(canvas))
    texture.colorSpace = SRGBColorSpace
    texture.minFilter = LinearFilter
    texture.generateMipmaps = false
    texture.anisotropy = context.renderer.capabilities.getMaxAnisotropy()

    const geo = s.track(new PlaneGeometry(look.w, look.h))
    const face = new Float32Array(CARDS)
    const back = new Float32Array(CARDS * 3)
    for (let i = 0; i < CARDS; i++) {
      face[i] = i % faces
      const c = i % faces === 0 ? gold : hues[Math.floor(random() * hues.length)]
      back.set([c.r, c.g, c.b], i * 3)
    }
    geo.setAttribute('face', new InstancedBufferAttribute(face, 1))
    geo.setAttribute('back', new InstancedBufferAttribute(back, 3))
    const mat = s.track(
      new ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: { uFaces: { value: texture }, uCols: { value: cols }, uRows: { value: rows } },
        side: DoubleSide
      })
    )
    const box = context.textBox
    const side = (box.left + box.right) / 2 < 0.5 ? 1 : -1
    const open = 0.5 + (openX(box) - 0.5) * 0.65
    const deck = new InstancedMesh(geo, mat, CARDS)
    deck.frustumCulled = false
    // A hand of cards lying back on a table, turned toward the open side.
    deck.position.set(0, 0.2, 0)
    deck.rotation.set(-0.55, -side * 0.32, 0)
    const shadowMat = s.track(
      new ShaderMaterial({
        vertexShader: SHADOW_VERT,
        fragmentShader: SHADOW_FRAG,
        transparent: true,
        depthWrite: false,
        side: DoubleSide
      })
    )
    const shadow = new InstancedMesh(geo, shadowMat, CARDS)
    shadow.instanceMatrix = deck.instanceMatrix
    shadow.frustumCulled = false
    shadow.position.copy(deck.position)
    shadow.rotation.copy(deck.rotation)
    shadow.renderOrder = -1
    s.scene.add(shadow, deck)
    const pose = new Object3D()
    const pivotY = -RADIUS + 0.6

    const draw = (t: number): void => {
      const sec = t / 1000
      for (let i = 0; i < CARDS; i++) {
        const u = (((i / CARDS + sec * TURN) % 1) + 1) % 1
        const angle = (u - 0.5) * 2.5
        // Dealt in at one end of the fan, gathered back at the other.
        const scale = smooth(u / 0.07) * smooth((1 - u) / 0.07)
        // Rising out of the fan as it passes the top, turning to face you.
        const lift = Math.exp(-(((u - 0.5) / 0.07) ** 2))
        pose.position.set(
          Math.sin(angle) * RADIUS * (1 - 0.3 * lift),
          pivotY + Math.cos(angle) * RADIUS + lift * 0.8,
          u * 0.5 + lift * 2.6
        )
        // Standing up out of the tilted fan to face the camera.
        pose.rotation.set(
          0.5 * lift,
          side * 0.3 * lift + Math.sin(u * Math.PI * 6 + i) * 0.12 * (1 - lift),
          -angle * (1 - lift)
        )
        pose.scale.setScalar(Math.max(0.0001, scale))
        pose.updateMatrix()
        deck.setMatrixAt(i, pose.matrix)
      }
      deck.instanceMatrix.needsUpdate = true
      const sway = Math.sin(sec * 0.25)
      s.camera.position.set(-side * 1.2 + sway * 2.5, 3.5 + Math.sin(sec * 0.17) * 0.6, 34)
      s.camera.lookAt(0, 0.5, 0)
      aimStretched(s.camera, open)
      s.render()
    }

    return {
      introMs: 0,
      frame: draw,
      still: () => draw(4000),
      resize: s.resize,
      skipIntro: () => {},
      dispose: s.dispose
    }
  }
}

export const PAGE_LOOK = PAGE

export default deckScene('slide', SLIDE)
