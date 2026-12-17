/**
 * Exercises the Wrapped letter mask's pure parts
 * (`src/renderer/src/components/wrapped/textMask.ts`): the halo radius, the
 * line grouping and the GLSL contract every scene includes.
 *
 *   npx esbuild scripts/wrapped-textmask-check.ts --bundle --platform=node --format=esm --external:three --outfile=out/checks/textmask.mjs
 *   node out/checks/textmask.mjs
 *
 * Exits 1 on any failure.
 */
import {
  TEXT_MASK_GLSL,
  corePx,
  haloPx,
  lineBoxes
} from '../src/renderer/src/components/wrapped/textMask'

let failed = 0
function ok(name: string, pass: boolean, detail = ''): void {
  if (!pass) failed += 1
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${pass ? '' : ` -- ${detail}`}`)
}

console.log('haloPx')
ok('headline falloff: 0.06 x font', Math.abs(haloPx(80, 0.5) - 2.4) < 1e-9, String(haloPx(80, 0.5)))
ok(
  'detail falloff: sigma of 2 mask px (the 8 device px falloff floor) wins',
  haloPx(13, 0.5) === 2,
  String(haloPx(13, 0.5))
)
ok('headline core: 0.05 x font', Math.abs(corePx(200, 0.5) - 5) < 1e-9, String(corePx(200, 0.5)))
ok(
  'detail core: the 6 device px (3 mask px) floor wins',
  corePx(13, 0.5) === 3,
  String(corePx(13, 0.5))
)

console.log('lineBoxes')
const two = lineBoxes([
  { left: 10, top: 100, width: 50, height: 40 },
  { left: 70, top: 100, width: 30, height: 40 },
  { left: 10, top: 150, width: 60, height: 40 }
])
ok('two rendered lines give two boxes', two.length === 2, JSON.stringify(two))
ok(
  'the first box spans both words',
  two[0]?.left === 10 && two[0]?.width === 90 && two[0]?.top === 100,
  JSON.stringify(two[0])
)
ok('the second box is the next line', two[1]?.top === 150 && two[1]?.width === 60)
const dropped = lineBoxes([
  { left: 10, top: 100, width: 0, height: 40 },
  { left: 20, top: 100, width: 30, height: 40 }
])
ok(
  'an empty rect is dropped',
  dropped.length === 1 && dropped[0].left === 20,
  JSON.stringify(dropped)
)

console.log('TEXT_MASK_GLSL')
for (const needle of ['uTextMask', 'uTextMaskSize', 'float textMask()']) {
  ok(`declares ${needle}`, TEXT_MASK_GLSL.includes(needle))
}

if (failed > 0) {
  console.log(`\n${failed} failed`)
  process.exit(1)
}
console.log('\nall passed')
