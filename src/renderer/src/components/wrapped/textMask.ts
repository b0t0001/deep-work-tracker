/**
 * The text mask: where the slide's words are, as a wide soft box per line, in
 * one texture every scene samples.
 *
 * Each rendered text line's box, expanded by 2.5% of the width, is held at 1
 * and falls to 0 over 4 x max(12, 0.014 W) CSS px with a smoothstep - the
 * blossom slide's original `QUIET` shape, the one the user liked. A mask
 * shaped like the letters was tried and rejected: it traced every word in the
 * ground (*"the blue outline looks horrendous"*). The falloff is so wide that
 * no edge reads, and a scene fades its art to its own ground by it.
 *
 * - **Half the drawing size.** The mask is soft, so half resolution loses
 *   nothing and quarters the upload (3.7 MB at 2560x1440 and DPR 1).
 * - **Computed per pixel**, as the GLSL did: the distance to each line box,
 *   max over the lines, so it is exactly that smoothstep rather than a blur
 *   approximating it.
 * - **It follows the entrance.** While a line rises in, the stage redraws this
 *   every frame and each line's box is scaled by how far its fade has got.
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

/** The held margin round a line box, CSS px, for a drawing W CSS px wide. */
export function boxPad(cssW: number): number {
  return 0.025 * cssW
}

/** The falloff's width beyond the margin, CSS px: 4 x the old blossom `uSoft`. */
export function boxFeather(cssW: number): number {
  return 4 * Math.max(12, 0.014 * cssW)
}

/** The mask at `dist` CSS px from a line box: 1 - smoothstep(pad, pad + feather, dist). */
export function boxFalloff(dist: number, cssW: number): number {
  const t = Math.min(1, Math.max(0, (dist - boxPad(cssW)) / boxFeather(cssW)))
  return 1 - t * t * (3 - 2 * t)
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

/**
 * The slide's lines, then the controls over the scene: Back, the count, Next
 * and Close have no fill of their own, so the art fades under them the same
 * way (the scene caps they had were replaced by this).
 */
/**
 * How far the art fades under the text, per slide: the user chose a faint
 * fade over a clear box (12/17/2026, "B"), so each slide fades only as far as
 * its text needs to hold 4.5:1 - the lowest of 0.45 / 0.6 / 0.75 / 0.9 / 1
 * that passed the story check at 1150, animated and reduced motion.
 */
/**
 * The user turned the mask off (12/17/2026, "can you just remove the mask
 * altogether on all slides"), then asked for it back "very, very slight".
 * SLIGHT scales every slide's strength below, so the art only barely steps
 * back behind the words. MASK_ON false draws it empty.
 */
const MASK_ON = true
const SLIGHT = 0.25

const STRENGTH: Record<string, number> = {
  bigday: 0.45,
  closing: 0.45,
  equivalent: 0.45,
  peak: 0.6,
  streak: 0.6,
  timer: 0.6,
  month: 0.75,
  newprojects: 0.75,
  output: 0.75,
  projects: 0.75,
  week: 0.75,
  hours: 0.9,
  years: 0.9
}

function strengthOf(root: HTMLElement): number {
  const slides = root.querySelectorAll('.wrapped__slide')
  const cls = slides.length === 0 ? '' : slides[slides.length - 1].className
  const id = /wrapped__slide--([a-z]+)/.exec(cls)?.[1] ?? ''
  return SLIGHT * (STRENGTH[id] ?? 1)
}

const LINES = [
  '.wrapped__headline',
  '.wrapped__caption',
  '.wrapped__detail',
  '.wrapped__foot > *',
  '.wrapped__close'
]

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
  canvas.width = canvas.height = 1
  const ctx = canvas.getContext('2d')
  let pixels = ctx?.createImageData(1, 1) ?? null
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
    if (ctx === null || pixels === null) return
    const deviceW = Math.max(1, Math.round(cssW * ratio))
    const deviceH = Math.max(1, Math.round(cssH * ratio))
    const w = Math.max(1, Math.round(deviceW / 2))
    const h = Math.max(1, Math.round(deviceH / 2))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
      pixels = ctx.createImageData(w, h)
      // A texture's storage is fixed at its first upload; a new size needs a new one.
      texture.dispose()
    }
    uniforms.uTextMaskSize.value.set(deviceW, deviceH)
    texture.needsUpdate = true
    const data = pixels.data
    data.fill(0)
    if (MASK_ON && root !== null) {
      const scale = w / cssW
      const reach = boxPad(cssW) + boxFeather(cssW)
      const origin = root.getBoundingClientRect()
      const strength = strengthOf(root)
      for (const el of root.querySelectorAll<HTMLElement>(LINES.join(','))) {
        if (colourAlpha(getComputedStyle(el).color) <= 0) continue
        const alpha = fadedIn(el, root) * strength
        if (alpha <= 0) continue
        range.selectNodeContents(el)
        for (const l of lineBoxes(Array.from(range.getClientRects()))) {
          const x0 = l.left - origin.left
          const y0 = l.top - origin.top
          const x1 = x0 + l.width
          const y1 = y0 + l.height
          const px0 = Math.max(0, Math.floor((x0 - reach) * scale))
          const px1 = Math.min(w, Math.ceil((x1 + reach) * scale))
          const py0 = Math.max(0, Math.floor((y0 - reach) * scale))
          const py1 = Math.min(h, Math.ceil((y1 + reach) * scale))
          for (let py = py0; py < py1; py += 1) {
            const y = (py + 0.5) / scale
            const dy = Math.max(y0 - y, y - y1, 0)
            for (let px = px0; px < px1; px += 1) {
              const x = (px + 0.5) / scale
              const dx = Math.max(x0 - x, x - x1, 0)
              const v = Math.round(255 * alpha * boxFalloff(Math.hypot(dx, dy), cssW))
              const i = (py * w + px) * 4
              if (v > data[i + 3]) {
                data[i] = data[i + 1] = data[i + 2] = 255
                data[i + 3] = v
              }
            }
          }
        }
      }
    }
    ctx.putImageData(pixels, 0, 0)
  }

  const animating = (root: HTMLElement | null): boolean => {
    if (!MASK_ON || root === null) return false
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
    canvas.width = 0
  }

  return { uniforms, update, clear, animating, dispose }
}
