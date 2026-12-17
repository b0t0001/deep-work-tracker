/**
 * The `match` transition's pure parts: the zoom and blend curves and the tile
 * pairing. Bundle with esbuild (`--format=esm`, three external is fine since
 * only the exported functions run) and run with node. Exits 1 on any failure.
 */
import {
  BLEND,
  DEEP,
  GRID,
  blendAt,
  flatAt,
  pickPair,
  zoomAt
} from '../src/renderer/src/components/wrapped/transitions/match'

let failed = 0
function ok(name: string, pass: boolean, detail = ''): void {
  if (!pass) failed += 1
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${pass ? '' : ` -- ${detail}`}`)
}

// Curves.
let min = Infinity
let monotoneIn = true
for (let i = 0; i <= 1000; i++) {
  const p = i / 1000
  min = Math.min(min, zoomAt(p))
  if (p > 0 && p <= 0.5 && zoomAt(p) < zoomAt(p - 0.001) - 1e-9) monotoneIn = false
}
ok('zoom never below 1', min >= 1 - 1e-9, String(min))
ok('zoom is 1 at both ends', zoomAt(0) === 1 && zoomAt(1) === 1)
ok('zoom is DEEP at the middle', Math.abs(zoomAt(0.5) - DEEP) < 1e-9)
ok('zoom rises through the first leg', monotoneIn)
ok('nothing of the incoming frame before the blend', blendAt(0.5 - BLEND - 0.001) === 0)
ok('all of it after', blendAt(0.5 + BLEND + 0.001) === 1)
ok(
  'the blend is at near-full magnification',
  zoomAt(0.5 - BLEND) > DEEP * 0.95,
  String(zoomAt(0.5 - BLEND))
)

ok('no flat colour at either end', flatAt(0) === 0 && flatAt(1) === 0)
ok(
  'solid colour across the swap',
  flatAt(0.5 - BLEND) === 1 && flatAt(0.5) === 1 && flatAt(0.5 + BLEND) === 1
)
ok('flat rises with the zoom', flatAt(0.25) > 0 && flatAt(0.25) < 1)

// Pairing: a 2*GRID x GRID RGBA map, left half outgoing, right half incoming.
const map = (fill: (half: number, tx: number, ty: number) => number[]): Uint8Array => {
  const out = new Uint8Array(GRID * 2 * GRID * 4)
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID * 2; x++) {
      const half = x < GRID ? 0 : 1
      out.set(fill(half, x % GRID, y), (y * GRID * 2 + x) * 4)
    }
  }
  return out
}
const centre = (tx: number, ty: number): [number, number] => [(tx + 0.5) / GRID, (ty + 0.5) / GRID]
const same = (a: [number, number], b: [number, number]): boolean =>
  Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9

// Black ground both sides, one pink tile out at (3,5) and one in at (12,2).
const pink = map((h, x, y) =>
  (h === 0 && x === 3 && y === 5) || (h === 1 && x === 12 && y === 2)
    ? [255, 61, 139, 0]
    : [11, 12, 16, 0]
)
// Black ties everywhere; detail must break it.
const detailed = map((h, x, y) =>
  (h === 0 && x === 7 && y === 9) || (h === 1 && x === 1 && y === 14)
    ? [12, 12, 16, 200]
    : [11, 12, 16, 0]
)
const p1 = pickPair(pink)
ok(
  'the flat colour is the mean of the paired tiles',
  p1.colour.every((c, k) => Math.abs(c - [11, 12, 16][k] / 255) < 1e-9),
  JSON.stringify(p1.colour)
)
ok('black against black is a match', p1.distance < 0.01, String(p1.distance))
const p2 = pickPair(detailed)
ok(
  'ties go to the tiles with detail',
  same(p2.from, centre(7, 9)) && same(p2.to, centre(1, 14)),
  JSON.stringify(p2)
)
// Paper out, night in except one pale tile: the pale tile is the one to land on.
const pale = map((h, x, y) =>
  h === 0 ? [243, 239, 230, 0] : x === 4 && y === 4 ? [240, 236, 228, 0] : [11, 12, 16, 0]
)
const p3 = pickPair(pale)
ok('the closest colour is found across the frames', same(p3.to, centre(4, 4)), JSON.stringify(p3))

if (failed > 0) {
  console.log(`\n${failed} failed`)
  process.exit(1)
}
console.log('\nall passed')
