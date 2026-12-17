/**
 * The closing slide's total as a pink neon sign (`notes/wrapped-frames/proto/15-closing-neon.html`).
 *
 * Every letter is drawn into one canvas in two passes - all the lit letters'
 * sides first, then all their faces and tubes - so a face hides any
 * neighbour's sides behind it, as on a real sign. An unlit letter draws
 * nothing. The canvas is redrawn only on a frame where some letter's lit value
 * changed, and uploaded only then.
 *
 * The canvas is shown on a quad whose corners `place` sets in screen pixels.
 * The quad is a projective map (the far end at 1/(1+k) scale), so the texture
 * coordinates carry `q` and are divided per fragment: affine interpolation
 * would bend the letters along the quad's diagonal.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  ShaderMaterial
} from 'three'
import { litAt, signGlyphs, signLayout, skipLit } from '@shared/wrappedScenes/neon'
import { hashSeed } from '../../sceneKitA'

/** The mockup's off-screen canvas: 1700x560, baseline at 500, 300 px type. */
export const OW = 1700
// Taller than the mockup's 560: a comma's descent and its glow were cut off at 560.
export const OH = 640
export const OB = 500
const FS = 300
const STRETCH = 1.4
const MARGIN = 56
/** Canvas px from the baseline to the top of a lit letter's art (cap height x 1.4, plus the sides), and below it to a comma's foot and glow. */
export const SIGN_RISE = 330
export const SIGN_DROP = 110
/** Tube glow layers: [blur, alpha]. */
const GLOW: readonly (readonly [number, number])[] = [
  [60, 0.55],
  [22, 0.9],
  [8, 1]
]
/** The 26 side steps' colours, back (d = 26) to front (d = 1); index d - 1. */
const SIDES = Array.from({ length: 26 }, (_, k) => {
  const f = 1 - (k + 1) / 26
  return `rgb(${(60 + 150 * f * f) | 0},${(12 + 30 * f * f) | 0},${(40 + 80 * f * f) | 0})`
})
/** How much smaller the far end is: 1/(1+K). */
export const K = 1

const VERT = /* glsl */ `
attribute vec3 aq;
varying vec3 vq;
void main() {
  vq = aq;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`
const FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
varying vec3 vq;
void main() {
  vec4 c = texture2D(uMap, vq.xy / vq.z);
  gl_FragColor = c;
}
`

export interface Sign {
  mesh: Mesh
  /** Redraw if any letter changed; false once every letter is fully lit and nothing was redrawn. */
  draw(tSec: number, skipMs: number | null): boolean
  /** The fraction of letters lit at the last draw, for the spill on the hill. */
  readonly lit: number
  /**
   * Put the sign on screen (CSS px, in a `width` x `height` frame): its foot
   * from (x0, y0) to (x0 + span, y1), the canvas scaled by `m` at the near end.
   */
  place(
    x0: number,
    y0: number,
    span: number,
    y1: number,
    m: number,
    width: number,
    height: number
  ): void
  /** Where the last letter's right edge falls across the canvas, 0 to 1 (the quad's u). */
  readonly uEnd: number
  /** The font arrived: re-measure, and redraw at the next `draw`. */
  invalidate(): void
  dispose(): void
}

export function createSign(text: string, maxWidth = OW - MARGIN - 24): Sign {
  const glyphAt = signGlyphs(text)
  const chars = glyphAt.map((c) => text[c])
  const seed = hashSeed(text)
  const canvas = document.createElement('canvas')
  canvas.width = OW
  canvas.height = OH
  const g = canvas.getContext('2d')
  const texture = new CanvasTexture(canvas)
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter

  const geometry = new BufferGeometry()
  const pos = new BufferAttribute(new Float32Array(12), 3)
  const aq = new BufferAttribute(new Float32Array(12), 3)
  geometry.setAttribute('position', pos)
  geometry.setAttribute('aq', aq)
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  const material = new ShaderMaterial({
    uniforms: { uMap: { value: texture } },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    blending: AdditiveBlending,
    depthTest: false,
    depthWrite: false
  })
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 1

  const last = chars.map(() => -1)
  const now = chars.map(() => 0)
  let from: number[] | null = null
  let lit = 0

  let scale = 1
  let xs: number[] = []
  let uEnd = 0.8
  const measure = (): void => {
    if (g === null) return
    g.font = `800 ${FS}px Archivo, system-ui, sans-serif`
    // Laid out over every character, spaces included, so `1,020 h` keeps its space.
    const widths = text.split('').map((c) => g.measureText(c).width)
    ;({ scale, xs } = signLayout(widths, FS * 0.06, maxWidth))
    const n = widths.length - 1
    uEnd = n < 0 ? 0 : Math.min(1, (MARGIN + xs[n] + (widths[n] * scale) / 2) / OW)
  }
  measure()

  const paint = (): void => {
    if (g === null) return
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.clearRect(0, 0, OW, OH)
    g.font = `800 ${FS}px Archivo, system-ui, sans-serif`
    g.textAlign = 'center'
    const at = (i: number): void => {
      g.setTransform(scale, 0, 0, scale * STRETCH, MARGIN + xs[glyphAt[i]], OB)
    }
    // Pass 1: every lit letter's sides, running back and to the left behind the faces.
    chars.forEach((ch, i) => {
      const L = now[i]
      if (!(L > 0)) return
      at(i)
      g.globalAlpha = L
      g.shadowBlur = 0
      for (let d = 26; d >= 1; d--) {
        g.fillStyle = SIDES[d - 1]
        g.fillText(ch, -d * 1.9, -d * 0.75)
      }
    })
    // Pass 2: faces and tubes, all in one plane in front.
    chars.forEach((ch, i) => {
      const L = now[i]
      if (!(L > 0)) return
      at(i)
      g.shadowBlur = 0
      g.globalAlpha = 1
      g.fillStyle = 'rgb(70,16,44)'
      g.fillText(ch, 0, 0)
      g.shadowColor = '#ff3d8b'
      g.strokeStyle = '#ff4f96'
      g.lineWidth = FS * 0.05
      for (const [b, a] of GLOW) {
        g.shadowBlur = b * scale
        g.globalAlpha = a * L
        g.strokeText(ch, 0, 0)
      }
      g.shadowBlur = 0
      g.globalAlpha = L
      g.strokeStyle = '#ffe6f0'
      g.lineWidth = FS * 0.018
      g.strokeText(ch, 0, 0)
    })
    texture.needsUpdate = true
  }

  return {
    mesh,
    get lit() {
      return lit
    },
    get uEnd() {
      return uEnd
    },
    draw(tSec: number, skipMs: number | null): boolean {
      // R2: a skip eases each letter up from the value it had when the skip came.
      if (skipMs !== null && from === null) from = last.map((v) => Math.max(0, v))
      let changed = false
      let all = true
      let on = 0
      for (let i = 0; i < chars.length; i++) {
        const L = from !== null && skipMs !== null ? skipLit(from[i], skipMs) : litAt(i, tSec, seed)
        now[i] = L
        if (L !== last[i]) changed = true
        if (L < 1) all = false
        if (L > 0) on++
      }
      lit = chars.length === 0 ? 1 : on / chars.length
      if (changed) {
        paint()
        for (let i = 0; i < chars.length; i++) last[i] = now[i]
      }
      return changed || !all
    },
    place(x0, y0, span, y1, m, width, height) {
      const p = pos.array as Float32Array
      const q = aq.array as Float32Array
      const ndc = (i: number, x: number, y: number): void => {
        p[i * 3] = (x / width) * 2 - 1
        p[i * 3 + 1] = 1 - (y / height) * 2
      }
      const far = m / (1 + K)
      // Corners: near top, near bottom, far bottom, far top. v is 1 at the canvas top (flipY).
      ndc(0, x0, y0 - OB * m)
      ndc(1, x0, y0 + (OH - OB) * m)
      ndc(2, x0 + span, y1 + (OH - OB) * far)
      ndc(3, x0 + span, y1 - OB * far)
      const w = 1 / (1 + K)
      const uv = [
        [0, 1, 1],
        [0, 0, 1],
        [w, 0, w],
        [w, w, w]
      ]
      uv.forEach((c, i) => q.set(c, i * 3))
      pos.needsUpdate = true
      aq.needsUpdate = true
    },
    invalidate() {
      measure()
      last.fill(-1)
    },
    dispose() {
      geometry.dispose()
      material.dispose()
      texture.dispose()
      canvas.width = 0
    }
  }
}
