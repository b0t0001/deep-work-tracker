/**
 * The 4.5:1 arithmetic scenes use to cap their own light behind a line of
 * text: WCAG relative luminance on sRGB hexes, and the brightest grey a line
 * can sit on.
 */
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
