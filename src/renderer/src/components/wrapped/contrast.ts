/**
 * Colour and text-measuring helpers the scenes share: sRGB hexes as bytes,
 * display values for render targets, and each text line's extent (projects
 * lays its labels out clear of the words with it).
 */
import { Color } from 'three'

export const rgb = (hex: string): [number, number, number] => {
  // parse the sRGB hex itself: Color holds linear components
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
/** A hex as the value a render target must hold to show it: targets hold display values. */
export const display = (hex: string): Color => new Color(hex).convertLinearToSRGB()

/** The slide's text lines. */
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
