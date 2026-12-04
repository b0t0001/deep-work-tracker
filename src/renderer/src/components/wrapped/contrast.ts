/**
 * The 4.5:1 arithmetic scenes use to cap their own light behind a line of
 * text: WCAG relative luminance on sRGB hexes, and the brightest grey a line
 * can sit on - plus the colour and text-measuring helpers those scenes share.
 */
import { Color } from 'three'
import type { Vector4, WebGLRenderer } from 'three'

export const rgb = (hex: string): [number, number, number] => {
  // parse the sRGB hex itself: Color holds linear components, which lin() would linearize twice
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
export const lin = (v: number): number => {
  v /= 255
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}
export const lum = (c: number[]): number =>
  0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])
export const contrast = (a: number, b: number): number =>
  (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

/** The brightest grey a line of this colour can sit on and still reach 4.5:1, less a hair. */
export function capFor(hex: string, opacity: number): number {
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

/** A hex as the value a render target must hold to show it: targets hold display values. */
export const display = (hex: string): Color => new Color(hex).convertLinearToSRGB()

/** The slide's text lines, measured each frame so a cap hugs the words. */
export const TEXT_LINES = ['.wrapped__headline', '.wrapped__caption', '.wrapped__detail']

let range: Range | null = null
/** The extent of each text line's own words (not its box), or null where a line is absent. */
export function lineRects(): (DOMRect | null)[] {
  range ??= document.createRange()
  const r = range
  return TEXT_LINES.map((sel) => {
    const el = document.querySelector(sel)
    if (el === null) return null
    r.selectNodeContents(el)
    return r.getBoundingClientRect()
  })
}

/**
 * Writes client rects into `out` as device pixels with y up, in the frame of a
 * drawing `width` x `height` CSS pixels on the renderer's canvas; an absent
 * rect, or a canvas with no size, is parked far off screen.
 */
export function placeRects(
  renderer: WebGLRenderer,
  width: number,
  height: number,
  rects: readonly (DOMRect | null)[],
  out: Vector4[]
): void {
  const pr = renderer.getPixelRatio()
  const c = renderer.domElement.getBoundingClientRect()
  const sx = c.width === 0 ? 0 : (width / c.width) * pr
  const sy = c.height === 0 ? 0 : (height / c.height) * pr
  rects.forEach((r, i) => {
    if (i >= out.length) return
    if (r === null || sx === 0) out[i].set(-1e4, -1e4, -1e4, -1e4)
    else
      out[i].set(
        (r.left - c.left) * sx,
        (c.bottom - r.bottom) * sy,
        (r.right - c.left) * sx,
        (c.bottom - r.top) * sy
      )
  })
}
