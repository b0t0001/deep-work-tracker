/**
 * Exercises the Wrapped letter mask's pure parts
 * (`src/renderer/src/components/wrapped/textMask.ts`): the box falloff, the
 * line grouping and the GLSL contract every scene includes.
 *
 *   npx esbuild scripts/wrapped-textmask-check.ts --bundle --platform=node --format=esm --external:three --outfile=out/checks/textmask.mjs
 *   node out/checks/textmask.mjs
 *
 * Exits 1 on any failure.
 */
import {
  TEXT_MASK_GLSL,
  boxFalloff,
  boxFeather,
  boxPad,
  lineBoxes
} from '../src/renderer/src/components/wrapped/textMask'

let failed = 0
function ok(name: string, pass: boolean, detail = ''): void {
  if (!pass) failed += 1
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${pass ? '' : ` -- ${detail}`}`)
}

const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9
console.log('box falloff')
ok('pad at W 1150: 28.75', near(boxPad(1150), 28.75), String(boxPad(1150)))
ok('feather at W 1150: 4 x 16.1 = 64.4', near(boxFeather(1150), 64.4), String(boxFeather(1150)))
ok('feather floor: 4 x 12 = 48 at W 600', near(boxFeather(600), 48), String(boxFeather(600)))
ok('inside the box: 1', boxFalloff(0, 1150) === 1)
ok('at the pad: 1', boxFalloff(28.75, 1150) === 1)
ok('halfway down the feather: 0.5', near(boxFalloff(28.75 + 32.2, 1150), 0.5))
ok(
  'a quarter down: smoothstep 0.84375',
  near(boxFalloff(28.75 + 16.1, 1150), 0.84375),
  String(boxFalloff(28.75 + 16.1, 1150))
)
ok('at pad + feather: 0', boxFalloff(28.75 + 64.4, 1150) === 0)
ok('beyond: 0', boxFalloff(500, 1150) === 0)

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
