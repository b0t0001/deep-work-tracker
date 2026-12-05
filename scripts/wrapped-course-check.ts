/**
 * Exercises the course slide's pure parts (`src/shared/wrappedScenes/course.ts`):
 * the A1 recolour, the depth bands, and that the vendored generator is seeded
 * and leaves the global Math.random alone.
 *
 *   npx esbuild scripts/wrapped-course-check.ts --bundle --platform=node --format=esm --outfile=out/checks/course.mjs
 *   node out/checks/course.mjs
 *
 * Exits 1 on any failure.
 */
import { SCROLL, SEED, bandOf, farOf, keep, recolor } from '../src/shared/wrappedScenes/course'
import { paintScroll } from '../src/renderer/src/components/wrapped/scenes/shanshui/gen'

let passed = 0
let total = 0
function check(name: string, ok: boolean, got?: unknown): void {
  total++
  if (ok) passed++
  else console.log(`FAIL ${name}`, got ?? '')
}

// depth
check('far at the back', farOf(100) === 1)
check('near at the front', farOf(700) === 0)
check('far halfway', Math.abs(farOf(380) - 0.5) < 1e-9)

// recolour: the mockup's A1 driver, worked by hand
check('white stays white', recolor('rgba(240,240,240,0.5)', 500) === 'rgba(255,255,255,0.5)')
check(
  'wash, near',
  recolor('rgba(200,200,200,0.5)', 700) === 'rgba(150,172,190,0.6)',
  recolor('rgba(200,200,200,0.5)', 700)
)
check(
  'wash, far mixes halfway to pale',
  recolor('rgba(200,200,200,0.9)', 100) === 'rgba(193,205,215,1)',
  recolor('rgba(200,200,200,0.9)', 100)
)
check(
  'ink, near',
  recolor('rgba(100,100,100,0.5)', 700) === 'rgba(22,26,30,0.85)',
  recolor('rgba(100,100,100,0.5)', 700)
)
check('ink, far', recolor('rgb(0,0,0)', 100) === 'rgba(86,112,140,1)', recolor('rgb(0,0,0)', 100))
check('ink alpha capped at 1', recolor('rgba(10,10,10,0.8)', 380).endsWith(',1)'))
check(
  'ink, middle',
  recolor('rgba(50,50,50,0.4)', 380) === 'rgba(54,69,85,0.68)',
  recolor('rgba(50,50,50,0.4)', 380)
)
check('a colour is untouched', recolor('rgba(200,100,100,0.4)', 380) === 'rgba(200,100,100,0.4)')
check(
  'every colour in a string',
  recolor('fill:rgba(0,0,0,1);stroke:rgba(0,0,0,1)', 700) ===
    'fill:rgba(22,26,30,1);stroke:rgba(22,26,30,1)'
)
check('names are untouched', recolor('fill:white;stroke:none', 700) === 'fill:white;stroke:none')

// bands
check('water first', bandOf(-9700) === 0)
check('far band', bandOf(300) === 1)
check('middle band', bandOf(400) === 2)
check('near band', bandOf(600) === 3)
check('crop keeps the mockup range', keep(-511) && !keep(-512) && keep(3511) && !keep(3512))

// the generator
const before = Math.random
const a = paintScroll(SEED, SCROLL[0], SCROLL[1]).chunks
const b = paintScroll(SEED, SCROLL[0], SCROLL[1]).chunks
check('global Math.random untouched', Math.random === before)
check('deterministic', a.length === b.length && a.every((c, i) => c.svg === b[i].svg))
check(
  'sorted by y',
  a.every((c, i) => i === 0 || a[i - 1].y <= c.y)
)
const bands = a.filter((c) => keep(c.x)).map((c) => bandOf(c.y))
check(
  'bands are contiguous runs',
  bands.every((v, i) => i === 0 || bands[i - 1] <= v),
  bands.join('')
)
check(
  'every band present',
  [0, 1, 2, 3].every((v) => bands.includes(v as 0))
)

console.log(`${passed}/${total} passed`)
if (passed !== total) process.exit(1)
