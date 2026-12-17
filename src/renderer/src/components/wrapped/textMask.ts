/**
 * The letter mask: where the slide's words are, as a soft halo shaped like the
 * letters, in one texture every scene samples.
 *
 * Scenes used to keep their art off the text by dimming rectangles round each
 * line, which left a box of quiet art around a short word. This draws the
 * words themselves - each glyph where the DOM laid it out, in its own font -
 * and blurs them into a halo, so a scene can fade its art to its own ground in
 * the shape of the letters and nowhere else.
 *
 * - **Half the drawing size.** A halo is soft by definition, so half
 *   resolution loses nothing and keeps the upload under 1 MB at 2560x1440.
 * - **A core and a falloff.** The core is each glyph dilated by `corePx`
 *   (at least 6 device px, about 0.05 x the font) and held at 1: that is
 *   where the story check's `glyph` contrast figure looks, so contrast comes
 *   from the core. The falloff is the dilated glyph blurred by `haloPx`
 *   (0.06 x the font, floor 2 mask px), which falls to nothing about
 *   max(0.12 x the font, 8 device px) out - a
 *   soft edge that still follows each letter rather than merging a headline
 *   into one slab.
 * - **Glyph by glyph, not line by line.** Each character is drawn at its own
 *   range rect, so letter-spacing, tabular figures and kerning cannot drift
 *   the halo off the words along a long line. `lineBoxes` groups the rects
 *   into rendered lines, which bound the blur's work.
 * - **It follows the entrance.** While a line rises in, the stage redraws this
 *   every frame and each line's halo is scaled by how far its fade has got.
 */
import { CanvasTexture, LinearFilter, Vector2 } from 'three'
import type { Texture } from 'three'

/** Included by every scene shader that fades its art under the text. */
export const TEXT_MASK_GLSL = `
uniform sampler2D uTextMask;
uniform vec2 uTextMaskSize;
float textMask() {
  return texture2D(uTextMask, gl_FragCoord.xy / uTextMaskSize).a;
}
`

export interface TextMask {
  uniforms: { uTextMask: { value: Texture }; uTextMaskSize: { value: Vector2 } }
  update(root: HTMLElement | null, cssW: number, cssH: number, pixelRatio: number): void
  clear(): void
  animating(root: HTMLElement | null): boolean
  dispose(): void
}

type Box = { left: number; top: number; width: number; height: number }

/** The core's dilation radius in mask px; `scale` is mask px per CSS px. Floor 3 (6 device px): the core's anti-aliased edge is sampled a texel out, so 4 left wood inside the check's 2 px ring. */
export function corePx(fontPx: number, scale: number): number {
  return Math.max(3, 0.05 * fontPx * scale)
}

/**
 * The falloff's blur radius in mask px: twice the gain over it falls to ~0 at 2 sigma, so
 * max(0.12 x the font, 8 device px). The floor keeps a visible gap of ground round a caption.
 */
export function haloPx(fontPx: number, scale: number): number {
  return Math.max(2, 0.06 * fontPx * scale)
}

/** One box per rendered line: rects sharing a line merged, empty ones dropped. */
export function lineBoxes(rects: readonly Box[]): Box[] {
  const lines: Box[] = []
  for (const r of rects) {
    if (!(r.width > 0) || !(r.height > 0)) continue
    const mid = r.top + r.height / 2
    const line = lines.find((l) => mid > l.top && mid < l.top + l.height)
    if (line === undefined) {
      lines.push({ left: r.left, top: r.top, width: r.width, height: r.height })
      continue
    }
    const right = Math.max(line.left + line.width, r.left + r.width)
    const bottom = Math.max(line.top + line.height, r.top + r.height)
    line.left = Math.min(line.left, r.left)
    line.top = Math.min(line.top, r.top)
    line.width = right - line.left
    line.height = bottom - line.top
  }
  return lines
}

const LINES = ['.wrapped__headline', '.wrapped__caption', '.wrapped__detail']
/** How many times the blurred glyphs are added: the halo's gain, so a glyph edge reads 1. */
const GAIN = 2

function running(el: Element): boolean {
  return el.getAnimations().some((a) => a.playState === 'running')
}

/**
 * How far an element has faded in, 0..1, times its ancestors' opacity.
 *
 * The element's own opacity is divided by the opacity it rests at - the
 * detail line rests at 0.75, and its halo must still be 1 once it has landed.
 * The rest value is the end keyframe Chromium reports for the running
 * animation; with none running the element is at rest.
 */
function fadedIn(el: HTMLElement, root: HTMLElement): number {
  const own = Number(getComputedStyle(el).opacity)
  let rest = own
  for (const a of el.getAnimations()) {
    if (a.playState !== 'running' && a.playState !== 'paused') continue
    const frames = (a.effect as KeyframeEffect | null)?.getKeyframes() ?? []
    const end = frames.find((f) => f.offset === 1 && f.opacity !== undefined)
    rest = end === undefined ? 1 : Number(end.opacity)
  }
  let alpha = rest > 0 ? Math.min(1, own / rest) : 0
  for (let p = el.parentElement; p !== null && p !== root; p = p.parentElement) {
    alpha *= Number(getComputedStyle(p).opacity)
  }
  return alpha
}

function colourAlpha(colour: string): number {
  const parts = /rgba\(([^)]*)\)/.exec(colour)
  return parts === null ? 1 : Number(parts[1].split(',')[3])
}

export function createTextMask(): TextMask {
  const canvas = document.createElement('canvas')
  const sharp = document.createElement('canvas')
  const soft = document.createElement('canvas')
  canvas.width = sharp.width = soft.width = 1
  canvas.height = sharp.height = soft.height = 1
  const ctx = canvas.getContext('2d')
  const sharpCtx = sharp.getContext('2d')
  const softCtx = soft.getContext('2d')
  const texture = new CanvasTexture(canvas)
  texture.minFilter = LinearFilter
  texture.magFilter = LinearFilter
  texture.generateMipmaps = false
  const uniforms = {
    uTextMask: { value: texture as Texture },
    uTextMaskSize: { value: new Vector2(1, 1) }
  }
  const range = document.createRange()

  const clear = (): void => {
    ctx?.clearRect(0, 0, canvas.width, canvas.height)
    texture.needsUpdate = true
  }

  const update = (root: HTMLElement | null, cssW: number, cssH: number, ratio: number): void => {
    if (ctx === null || sharpCtx === null || softCtx === null) return
    const deviceW = Math.max(1, Math.round(cssW * ratio))
    const deviceH = Math.max(1, Math.round(cssH * ratio))
    const w = Math.max(1, Math.round(deviceW / 2))
    const h = Math.max(1, Math.round(deviceH / 2))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = sharp.width = soft.width = w
      canvas.height = sharp.height = soft.height = h
      // A texture's storage is fixed at its first upload; a new size needs a new one.
      texture.dispose()
    }
    uniforms.uTextMaskSize.value.set(deviceW, deviceH)
    ctx.clearRect(0, 0, w, h)
    texture.needsUpdate = true
    if (root === null) return

    const scale = w / cssW
    const origin = root.getBoundingClientRect()
    for (const selector of LINES) {
      const el = root.querySelector<HTMLElement>(selector)
      if (el === null) continue
      const style = getComputedStyle(el)
      if (colourAlpha(style.color) <= 0) continue
      const alpha = fadedIn(el, root)
      if (alpha <= 0) continue
      const fontPx = parseFloat(style.fontSize)
      const sigma = haloPx(fontPx, scale)
      const core = corePx(fontPx, scale)

      // The glyphs, sharp, each at its own rect, dilated by the core radius.
      sharpCtx.clearRect(0, 0, w, h)
      sharpCtx.font = `${style.fontStyle} ${style.fontWeight} ${fontPx * scale}px ${style.fontFamily}`
      sharpCtx.fillStyle = sharpCtx.strokeStyle = '#fff'
      sharpCtx.lineWidth = 2 * core
      sharpCtx.lineJoin = 'round'
      sharpCtx.textBaseline = 'alphabetic'
      const glyphs: Box[] = []
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const text = node.textContent ?? ''
        let i = 0
        for (const ch of text) {
          const at = i
          i += ch.length
          if (ch.trim() === '') continue
          range.setStart(node, at)
          range.setEnd(node, i)
          const r = range.getBoundingClientRect()
          if (!(r.width > 0)) continue
          const left = r.left - origin.left
          const top = r.top - origin.top
          glyphs.push({ left, top, width: r.width, height: r.height })
          const m = sharpCtx.measureText(ch)
          const ascent = m.fontBoundingBoxAscent
          // A digit is centred in its DOM rect: the canvas has no font-variant-numeric, so a
          // tabular figure is wider in the DOM than its proportional glyph here.
          const digit = ch >= '0' && ch <= '9'
          const x = digit ? (left + r.width / 2) * scale - m.width / 2 : left * scale
          const y = top * scale + ascent
          sharpCtx.fillText(ch, x, y)
          sharpCtx.strokeText(ch, x, y)
        }
      }

      // Per rendered line: the blur GAIN times over, then the sharp core on top.
      const pad = Math.ceil(3 * sigma + core + 3)
      softCtx.clearRect(0, 0, w, h)
      softCtx.globalCompositeOperation = 'lighter'
      const regions = lineBoxes(glyphs).map((l) => {
        const x = Math.max(0, Math.floor(l.left * scale) - pad)
        const y = Math.max(0, Math.floor(l.top * scale) - pad)
        return {
          x,
          y,
          rw: Math.min(w, Math.ceil((l.left + l.width) * scale) + pad) - x,
          rh: Math.min(h, Math.ceil((l.top + l.height) * scale) + pad) - y
        }
      })
      for (const { x, y, rw, rh } of regions) {
        if (rw <= 0 || rh <= 0) continue
        softCtx.filter = `blur(${sigma}px)`
        for (let k = 0; k < GAIN; k += 1) softCtx.drawImage(sharp, x, y, rw, rh, x, y, rw, rh)
        softCtx.filter = 'none'
        softCtx.drawImage(sharp, x, y, rw, rh, x, y, rw, rh)
      }
      softCtx.globalCompositeOperation = 'source-over'

      ctx.globalAlpha = alpha
      for (const { x, y, rw, rh } of regions) {
        if (rw > 0 && rh > 0) ctx.drawImage(soft, x, y, rw, rh, x, y, rw, rh)
      }
      ctx.globalAlpha = 1
    }
  }

  const animating = (root: HTMLElement | null): boolean => {
    if (root === null) return false
    if (root.querySelector('[data-counting]') !== null) return true
    const slide = root.querySelector('.wrapped__slide')
    if (slide !== null && running(slide)) return true
    return LINES.some((s) => {
      const el = root.querySelector(s)
      return el !== null && running(el)
    })
  }

  const dispose = (): void => {
    texture.dispose()
    canvas.width = sharp.width = soft.width = 0
  }

  return { uniforms, update, clear, animating, dispose }
}
