/**
 * The grove's slot writer (course slide): every tree the walk retains over
 * ten minutes is written into a slot, and the slot must come out finite, inside
 * its budget, and degenerate wherever the tree did not reach.
 * Run: npx esbuild scripts/wrapped-grove-check.ts --bundle --platform=node --format=esm --alias:@shared=./src/shared --outfile=out/checks/wrapped-grove-check.mjs && node out/checks/wrapped-grove-check.mjs
 */
import { BLOSSOMS_PER_TREE, retained } from '../src/shared/wrappedScenes/walk'
import {
  SEGS,
  WV,
  dropped,
  writeTree,
  type GroveBuffers
} from '../src/renderer/src/components/wrapped/scenes/blossom/trees'

let pass = 0
let fail = 0
const ok = (c: boolean, msg: string): void => {
  if (c) pass++
  else {
    fail++
    console.log('FAIL', msg)
  }
}
const BPT = BLOSSOMS_PER_TREE
const buf: GroveBuffers = {
  pos: new Float32Array(WV * 3),
  prev: new Float32Array(WV * 3),
  next: new Float32Array(WV * 3),
  wood: new Float32Array(WV * 4),
  offset: new Float32Array(BPT * 3),
  rotScale: new Float32Array(BPT * 2),
  sprite: new Float32Array(BPT),
  phase: new Float32Array(BPT)
}
const seen = new Set<object>()
let trees = 0
let full = 0
let segTotal = 0
let maxB = 0
let finite = true
let heights = true
for (let s = 0; s < 750; s += 3)
  for (const t of retained(s)) {
    if (seen.has(t)) continue
    seen.add(t)
    // dirty the slot first, so a missed zero shows
    buf.wood.fill(9)
    buf.rotScale.fill(9)
    writeTree(buf, 0, t)
    trees++
    let segs = 0
    for (let v = 30; v < WV; v += 4) if (buf.wood[v * 4] !== 0) segs++
    if (segs === SEGS) full++
    segTotal += segs
    let b = 0
    for (let k = 0; k < BPT; k++) if (buf.rotScale[k * 2 + 1] !== 0) b++
    maxB = Math.max(maxB, b)
    for (const a of Object.values(buf)) for (const x of a) if (!Number.isFinite(x)) finite = false
    for (let v = 0; v < WV; v++)
      if (buf.wood[v * 4] !== 0 && buf.pos[v * 3 + 2] < 0.3) heights = false
    for (let k = 0; k < b; k++) if (buf.offset[k * 3 + 2] < 0.3) heights = false
  }
ok(trees > 200, `wrote ${trees} trees`)
ok(finite, 'every value finite')
ok(heights, 'every live vertex and blossom stands above the camera (h >= 0.3)')
ok(maxB <= BPT && maxB > 50, `blossoms per tree <= ${BPT} (max ${maxB})`)
// past the cap the finest twigs (written last) are dropped; a tenth of all segments would thin the crowns visibly
const share = dropped.segs / (segTotal + dropped.segs)
ok(
  share < 0.1,
  `segments dropped: ${(share * 100).toFixed(1)}% (${full} of ${trees} trees at the cap)`
)
ok(dropped.blossoms === 0, `no blossom dropped (${dropped.blossoms})`)
console.log(
  `segments dropped over all trees: ${dropped.segs}; trees at cap ${full}/${trees}; max blossoms ${maxB}`
)
// determinism: the same tree writes the same slot
const t0 = [...seen][0] as Parameters<typeof writeTree>[2]
writeTree(buf, 0, t0)
const a = buf.pos.slice()
writeTree(buf, 0, t0)
ok(
  a.every((x, i) => x === buf.pos[i]),
  'a tree writes identically twice'
)
console.log(`${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
