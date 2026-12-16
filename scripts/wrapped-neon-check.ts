/**
 * Exercises the neon sign's pure maths (`src/shared/wrappedScenes/neon.ts`):
 * when each letter lights, the intro length, the skip ease and the layout.
 *
 *   npx esbuild scripts/wrapped-neon-check.ts --bundle --platform=node --format=esm --outfile=out/checks/neon.mjs
 *   node out/checks/neon.mjs
 *
 * Exits 1 on any failure.
 */
import {
  NEON,
  litAt,
  signGlyphs,
  signIntroMs,
  signLayout,
  skipLit
} from '../src/shared/wrappedScenes/neon'

let failed = 0
function ok(name: string, pass: boolean, detail = ''): void {
  if (!pass) failed += 1
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${pass ? '' : ` -- ${detail}`}`)
}

console.log('litAt')
ok('first letter dark before START', litAt(0, 0.79, 1) === 0)
ok('first letter lit at START (pattern[0])', litAt(0, 0.8, 1) === 1)
ok('pattern[1] is dark', litAt(0, 0.8 + 0.055, 1) === 0)
// Brief said litAt(2, 2.9, 1) === 1, but 2.9 is 0.1 s after letter 2 lights (2.8),
// which is pattern index 1 (0). Asserted against the mockup's `lit` instead.
ok('letter 2 at +0.1 s is pattern[1] (dark)', litAt(2, 2.9, 1) === 0)
ok('letter 2 at +0.6 s has settled (1 or 0.4)', [1, 0.4].includes(litAt(2, 2.8 + 0.6, 1)))
ok('letter 2 at +0.02 s is pattern[0] (lit)', litAt(2, 2.82, 1) === 1)
const s5a = litAt(1, 5, 7)
const s5b = litAt(1, 5, 7)
ok('settled value is 1 or 0.4', s5a === 1 || s5a === 0.4, String(s5a))
ok('settled value repeats for the same seed and time', s5a === s5b)
let flickers = 0
for (let t = 3; t < 300; t += 1 / 60) if (litAt(1, t, 42) === 0.4) flickers++
ok(
  'occasional 0.4 flicker occurs (seeded, rare)',
  flickers > 0 && flickers < 300 * 60 * 0.01,
  String(flickers)
)
ok(
  'NEON constants as specified',
  NEON.START === 0.8 &&
    NEON.GAP === 1.0 &&
    NEON.STEP === 0.055 &&
    NEON.SETTLE === 0.55 &&
    NEON.CAPTION_AFTER === 0.9
)

console.log('signGlyphs and signIntroMs')
ok(
  '"1,020 h" gives 6 glyphs (spaces skipped)',
  signGlyphs('1,020 h').length === 6,
  String(signGlyphs('1,020 h').length)
)
ok('"8 h" gives 2 glyphs', signGlyphs('8 h').length === 2)
ok('"1,020 h" intro is 6700 ms', signIntroMs('1,020 h') === 6700, String(signIntroMs('1,020 h')))
ok('"8 h" intro is 2700 ms', signIntroMs('8 h') === 2700, String(signIntroMs('8 h')))
ok('empty text does not go negative', signIntroMs('') === 1700, String(signIntroMs('')))

console.log('skipLit')
ok('skipLit(0, 0) is 0', skipLit(0, 0) === 0)
ok('skipLit(0.4, 0) is 0.4', skipLit(0.4, 0) === 0.4)
ok('skipLit(0, 350) is 1', skipLit(0, 350) === 1)
ok('skipLit(0.4, 400) is 1', skipLit(0.4, 400) === 1)
for (const from of [0, 0.4]) {
  let prev = -Infinity
  let mono = true
  for (let ms = 0; ms <= 400; ms++) {
    const v = skipLit(from, ms)
    if (v < prev) mono = false
    prev = v
  }
  ok(`monotone over 0..400 ms from ${from}`, mono)
}

console.log('signLayout')
const fit = signLayout([100, 100, 100], 20, 900)
ok('scale 1 when the total fits', fit.scale === 1)
ok(
  'centres left-aligned from 0',
  fit.xs[0] === 50 && fit.xs[1] === 170 && fit.xs[2] === 290,
  fit.xs.join(',')
)
const wide = signLayout(Array(8).fill(200), 20, 900)
ok('scale below 1 when the total is too wide', wide.scale < 1, String(wide.scale))
ok(
  'last glyph ends within maxWidth',
  wide.xs[7] + 100 * wide.scale <= 900 + 1e-9,
  String(wide.xs[7] + 100 * wide.scale)
)
ok('empty widths give no centres', signLayout([], 20, 900).xs.length === 0)

console.log(failed === 0 ? 'all passed' : `${failed} failed`)
if (failed > 0) process.exit(1)
