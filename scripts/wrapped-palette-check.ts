/** Wrapped's palette: every headline and body colour reads on its ground (4.5:1). */
import { readFileSync } from 'node:fs'
import { PALETTE, SLIDE_LOOK, slideLook } from '../src/shared/wrappedPalette'

let passed = 0
let total = 0
function check(name: string, ok: boolean): void {
  total++
  if (ok) passed++
  else console.log(`FAIL ${name}`)
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

for (const id of Object.keys(SLIDE_LOOK)) {
  const look = slideLook(id)
  check(`${id} headline`, contrast(look.headline, look.background) >= 4.5)
  check(`${id} text`, contrast(look.text, look.background) >= 4.5)
}
check(
  'course is ink on sky',
  SLIDE_LOOK.course.ground === 'sky' &&
    SLIDE_LOOK.course.headline === 'ink' &&
    contrast(PALETTE.ink, PALETTE.sky) >= 4.5
)
const unknown = slideLook('nope')
check('unknown is night', unknown.ground === 'night' && unknown.background === PALETTE.night)
check('unknown is yellow', unknown.headline === PALETTE.yellow)

// Every id buildWrapped can emit. longest, weekday and vslast only appear when
// the year's data supports them and are dropped on 2026's, so they fall back.
const CONDITIONAL = new Set(['longest', 'weekday', 'vslast'])
const source = readFileSync('src/shared/wrapped.ts', 'utf8')
const ids = new Set([...source.matchAll(/\bid: '([a-z]+)'/g)].map((m) => m[1]))
check('found the slide ids', ids.size >= 14)
for (const id of ids) check(`${id} has a look`, CONDITIONAL.has(id) || id in SLIDE_LOOK)

console.log(`${passed}/${total} passed`)
process.exit(passed === total ? 0 : 1)
