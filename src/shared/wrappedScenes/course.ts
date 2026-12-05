/**
 * The course slide's recolour and depth bands, pure so they can be checked.
 *
 * The generator (`scenes/shanshui/gen.js`) draws in greys. Frame A1 of the
 * approved mockup recolours each chunk by its depth: `far` runs 1 at the back
 * of the scroll to 0 at the front, grey ink becomes a mix of near-black and
 * blue-grey by it and is darkened 1.7x, light washes stay pale, white stays
 * white, and any colour that is not a grey is left alone. The numbers are the
 * mockup's driver, verbatim.
 */
type Rgb = [number, number, number]

export const A1 = {
  far: [86, 112, 140] as Rgb,
  near: [22, 26, 30] as Rgb,
  wash: [150, 172, 190] as Rgb,
  dark: 1.7
}

/** The generator's seed and the stretch of scroll the still is cut from. */
export const SEED = '20261205'
export const SCROLL: [number, number] = [0, 3000]
/** The crop, in scroll units: `300 0 1244.4 700`, sliced to fill. */
export const VIEW = { x: 300, y: 0, w: (700 * 16) / 9, h: 700 }

export const keep = (x: number): boolean => x > -512 && x < 3512

/** 0 near .. 1 far, from a chunk's scroll y. */
export const farOf = (y: number): number => Math.min(1, Math.max(0, (560 - y) / 360))

const mix = (a: readonly number[], b: readonly number[], t: number): number[] =>
  a.map((v, i) => Math.round(v + (b[i] - v) * t))

export function recolor(svg: string, y: number): string {
  const far = farOf(y)
  return svg.replace(
    /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/g,
    (m, rs: string, gs: string, bs: string, as?: string) => {
      const r = +rs
      const a = as === undefined ? 1 : +as
      if (r !== +gs || +gs !== +bs) return m
      if (r >= 235) return `rgba(255,255,255,${a})`
      if (r >= 170)
        return `rgba(${mix(A1.wash, [235, 238, 240], far * 0.5)},${Math.min(1, a * 1.2)})`
      return `rgba(${mix(A1.near, A1.far, far)},${Math.min(1, a * A1.dark)})`
    }
  )
}

/**
 * Which layer of the intro a chunk paints in: 0 water, 1 far, 2 middle, 3 near.
 * Water chunks are filed 10,000 above their mountain so they sort first.
 * The generator's chunks are sorted by y, so each layer is a contiguous run
 * and painting them in turn keeps the still's stacking exactly.
 */
export function bandOf(y: number): 0 | 1 | 2 | 3 {
  if (y < -5000) return 0
  const far = farOf(y)
  return far > 2 / 3 ? 1 : far > 1 / 3 ? 2 : 3
}

export const BANDS = 4
