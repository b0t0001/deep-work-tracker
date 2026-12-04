/**
 * Exercises the search and the brightness ceiling in
 * `src/renderer/src/components/wrapped/transitions/match.ts`.
 *
 * The GL half of that file cannot be tested here, but everything that decides
 * what the move does can: which tile is flown at, how far the push is allowed
 * to go, and the one claim the user's "buttery smooth" rests on - that the
 * frame's mean luminance never passes `max(meanFrom, meanTo)`. The curves in
 * `moveAt` are the same ones the fragment shader runs, so asserting the
 * ceiling over `moveAt` x `windowMean` asserts it of the shader.
 *
 *   npx esbuild scripts/wrapped-match-check.ts --bundle --platform=node --format=esm --outfile=out/checks/match.mjs
 *   node out/checks/match.mjs
 */
import {
  ALLOW,
  GRID,
  NEAR,
  moveAt,
  readMatch,
  windowMean
} from '../src/renderer/src/components/wrapped/transitions/match'
import { rgb } from '../src/renderer/src/components/wrapped/contrast'
import { PALETTE } from '../src/shared/wrappedPalette'

let bad = 0
const ok = (pass: boolean, message: string): void => {
  if (!pass) bad += 1
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${message}`)
}
const close = (a: number, b: number, eps: number, message: string): void =>
  ok(Math.abs(a - b) <= eps, `${message} (${a.toFixed(4)} vs ${b.toFixed(4)})`)

const srgb = (hex: string): [number, number, number] => {
  const [r, g, b] = rgb(hex)
  return [r / 255, g / 255, b / 255]
}
const luma = (c: readonly number[]): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

/**
 * A search pass's 256 pixels, built by hand. `distance` and the two luminances
 * are given per tile, exactly as the shader would have written them.
 */
function pass(
  tile: (x: number, y: number) => { distance: number; from: number; to: number }
): Uint8Array {
  const pixels = new Uint8Array(GRID * GRID * 4)
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const v = tile(x, y)
      const i = (y * GRID + x) * 4
      pixels[i] = Math.round(v.distance * 255)
      pixels[i + 1] = Math.round(v.from * 255)
      pixels[i + 2] = Math.round(v.to * 255)
      pixels[i + 3] = 255
    }
  }
  return pixels
}

const night = luma(srgb(PALETTE.night))
const paper = luma(srgb(PALETTE.paper))

// ---------------------------------------------------------------- the search

{
  // A night frame with one tile of the right hue at (11, 4).
  const found = readMatch(
    pass((x, y) => ({ distance: x === 11 && y === 4 ? 0.04 : 0.42, from: night, to: night })),
    srgb(PALETTE.yellow)
  )
  ok(found.matched, 'a patch of the next slide colour is found')
  close(found.centre[0], 11.5 / GRID, 1e-9, 'centre x is the tile centre')
  close(found.centre[1], 4.5 / GRID, 1e-9, 'centre y is the tile centre, y up')
  close(found.distance, 0.04, 0.004, 'the distance read back is the tile distance')
}

{
  // Nothing near: a uniform grey frame against a saturated accent.
  const found = readMatch(
    pass(() => ({ distance: 0.5, from: 0.3, to: 0.3 })),
    srgb(PALETTE.cyan)
  )
  ok(!found.matched, 'no near patch falls back')
  ok(found.centre[0] === 0.5 && found.centre[1] === 0.5, 'the fallback centre is the frame centre')
}

{
  // Exactly on the threshold counts as a match; a hair past it does not.
  const at = readMatch(
    pass(() => ({ distance: NEAR, from: night, to: night })),
    srgb(PALETTE.pink)
  )
  const past = readMatch(
    pass(() => ({ distance: NEAR + 0.02, from: night, to: night })),
    srgb(PALETTE.pink)
  )
  ok(at.matched && !past.matched, 'the threshold is inclusive and bites just past it')
}

// ------------------------------------------------------- the flat colour

{
  // Night to night: the accent is far brighter than either frame, so it is
  // scaled down to the ceiling and the handover is a dark version of it.
  const found = readMatch(
    pass(() => ({ distance: 0.1, from: night, to: night })),
    srgb(PALETTE.yellow)
  )
  close(luma(found.flat), night * 0.8, 0.002, 'the flat colour is held under the night ceiling')
  const hue = found.flat[0] / found.flat[2]
  const accent = srgb(PALETTE.yellow)
  close(hue, accent[0] / accent[2], 1e-6, 'scaling keeps the accent its own colour')
}

{
  // Night to paper: paper lifts the ceiling past the accent, so the accent is
  // used as it is rather than brightened to meet the ceiling.
  const found = readMatch(
    pass(() => ({ distance: 0.1, from: night, to: paper })),
    srgb(PALETTE.cobalt)
  )
  close(luma(found.flat), luma(srgb(PALETTE.cobalt)), 1e-9, 'a darker accent is left alone')
}

{
  const found = readMatch(
    pass(() => ({ distance: 0.1, from: 0, to: 0 })),
    srgb(PALETTE.yellow)
  )
  close(luma(found.flat), 0, 1e-9, 'two black frames hand over on black, not on the accent')
}

// ------------------------------------------------------------- the push cap

{
  // A dark patch of the right hue in a frame with bright corners: pushing in
  // only ever loses light, so the push runs to its limit.
  const dark = readMatch(
    pass((x, y) => ({
      distance: x === 8 && y === 8 ? 0.05 : 0.4,
      from: x > 2 && x < 13 && y > 2 && y < 13 ? 0.01 : 0.6,
      to: 0.2
    })),
    srgb(PALETTE.cyan)
  )
  ok(dark.zFrom > 2, `a dark patch is pushed into fully (${dark.zFrom.toFixed(2)})`)
}

{
  // A bright ring between a dark centre and a dark frame. The end of the walk
  // is dark, so a search from the top down would have stepped through it.
  const ring = pass((x, y) => {
    const r = Math.hypot(x - 7.5, y - 7.5)
    return { distance: x === 7 && y === 7 ? 0.05 : 0.4, from: r > 3 && r < 5 ? 0.9 : 0.02, to: 0.1 }
  })
  const found = readMatch(ring, srgb(PALETTE.orange))
  ok(found.zFrom < 2.2, `the push stops short of a bright ring (${found.zFrom.toFixed(2)})`)
}

// ------------------------------------------------- the ceiling over the move

/** The frame's mean luminance at `p`, from the same tile maps the search read. */
function meanAt(pixels: Uint8Array, found: ReturnType<typeof readMatch>, p: number): number {
  const map = new Float64Array(GRID * GRID)
  const move = moveAt(p, found)
  for (let i = 0; i < map.length; i++) {
    map[i] = pixels[i * 4 + (move.scene === 'from' ? 1 : 2)] / 255
  }
  const scene = windowMean(map, found.centre, move.zoom)
  return scene * (1 - move.flat) + luma(found.flat) * move.flat
}

const cases: [string, Uint8Array, [number, number, number]][] = [
  [
    'night to night, hue patch',
    pass((x, y) => ({
      distance: x === 3 && y === 12 ? 0.06 : 0.4,
      from: x === 3 && y === 12 ? night * 1.4 : night,
      to: night
    })),
    srgb(PALETTE.yellow)
  ],
  [
    'night to paper',
    pass((x, y) => ({ distance: x + y > 20 ? 0.12 : 0.45, from: night, to: paper })),
    srgb(PALETTE.cobalt)
  ],
  [
    'paper to night',
    pass((x) => ({ distance: x < 2 ? 0.3 : 0.6, from: paper, to: night })),
    srgb(PALETTE.orange)
  ],
  [
    'a bright ring, no match',
    pass((x, y) => {
      const r = Math.hypot(x - 7.5, y - 7.5)
      return { distance: 0.6, from: r > 3 && r < 5 ? 0.95 : 0.02, to: 0.1 }
    }),
    srgb(PALETTE.pink)
  ],
  [
    'a bright corner against a dark frame',
    pass((x, y) => ({
      distance: x > 13 && y > 13 ? 0.05 : 0.5,
      from: x > 13 && y > 13 ? 0.95 : 0.02,
      to: 0.4
    })),
    srgb(PALETTE.cyan)
  ],
  ['two black frames', pass(() => ({ distance: 0.9, from: 0, to: 0 })), srgb(PALETTE.yellow)],
  [
    // One very bright tile, and it is the one flown at. The push is allowed its
    // full length here only because the flat colour grows over the patch faster
    // than magnifying it brightens the frame - which the sweep is what proves.
    'one hot tile, flown at',
    pass((x, y) => ({
      distance: x === 8 && y === 8 ? 0.05 : 0.4,
      from: x === 8 && y === 8 ? 0.9 : night,
      to: night
    })),
    srgb(PALETTE.yellow)
  ]
]

console.log('')
console.log('  case                                 ceiling    peak   at p')
for (const [name, pixels, accent] of cases) {
  const found = readMatch(pixels, accent)
  const ceiling = Math.max(found.meanFrom, found.meanTo)
  let peak = 0
  let at = 0
  for (let p = 0; p <= 1.0001; p += 0.005) {
    const m = meanAt(pixels, found, p)
    if (m > peak) {
      peak = m
      at = p
    }
  }
  console.log(
    `  ${name.padEnd(36)} ${ceiling.toFixed(4)}  ${peak.toFixed(4)}  ${at.toFixed(2)}` +
      `   z ${found.zFrom.toFixed(2)}/${found.zTo.toFixed(2)}`
  )
  ok(peak <= ceiling + ALLOW, `${name}: the mean never passes max(meanFrom, meanTo)`)
  ok(moveAt(0, found).flat === 0, `${name}: the move starts on the outgoing frame alone`)
  ok(moveAt(1, found).flat === 0, `${name}: the move ends on the incoming frame alone`)
  close(moveAt(0, found).zoom, 1, 1e-9, `${name}: starts at rest`)
  close(moveAt(1, found).zoom, 1, 1e-9, `${name}: ends at rest`)
  let minZoom = Infinity
  for (let p = 0; p <= 1.0001; p += 0.005) minZoom = Math.min(minZoom, moveAt(p, found).zoom)
  ok(minZoom >= 1 - 1e-9, `${name}: magnification never drops below 1`)
}

// The handover is one colour: at it, neither scene contributes.
{
  const found = readMatch(
    pass(() => ({ distance: 0.05, from: 0.3, to: 0.6 })),
    srgb(PALETTE.cyan)
  )
  close(moveAt(0.45, found).flat, 1, 1e-9, 'at the handover the frame is the flat colour alone')
  ok(moveAt(0.449, found).flat > 0.999, 'and the frame either side of it is as well')
  ok(moveAt(0.451, found).flat > 0.99, 'and the frame either side of it is as well, after')
}

console.log('')
console.log(bad === 0 ? 'all checks passed' : `${bad} FAILED`)
process.exit(bad === 0 ? 0 : 1)
