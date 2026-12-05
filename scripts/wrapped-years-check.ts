/**
 * Exercises the years fall's arithmetic (`src/shared/wrappedScenes/years.ts`).
 *
 *   npx esbuild scripts/wrapped-years-check.ts --bundle --platform=node --format=esm --outfile=out/checks/years.mjs
 *   node out/checks/years.mjs
 *
 * Covers each year's share of the fall and the wrapped phase that keeps the
 * fall coordinate bounded. Exits 1 on any failure.
 */
import { fallPhase, yearShares } from '../src/shared/wrappedScenes/years'

let failed = 0
function eq(name: string, actual: unknown, expected: unknown): void {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failed += 1
  console.log(
    `  ${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` -- expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`
  )
}

// the real history: 229 h in 2023, 546 in 2024, 1,070 in 2025, 1,007 in 2026
const shares = yearShares([229, 546, 1070, 1007])
eq('four bands', shares.length, 4)
eq('they are shares of the whole fall', Math.round(shares.reduce((a, b) => a + b, 0)), 1)
eq('2025 is the longest band', shares.indexOf(Math.max(...shares)), 2)
eq('nothing is propped up to a minimum', yearShares([10, 0, 90])[1], 0)
eq('a history with no hours divides the fall evenly', yearShares([0, 0]), [0.5, 0.5])
eq('an empty history has no bands', yearShares([]), [])

const S = [0.25, 0.25, 0.25, 0.25]
eq('the fall starts in the first band', fallPhase(0, S, 8000, 3000).band, 0)
eq('and a quarter in, the second', fallPhase(2000, S, 8000, 3000).band, 1)
eq('the last band holds past the end', fallPhase(999000, S, 8000, 3000).band, 3)
eq('and reads as complete there', fallPhase(999000, S, 8000, 3000).bandT, 1)
eq('a zero-duration band is skipped, not divided by', fallPhase(1, [0, 1], 8000, 3000).band, 1)
eq('and its bandT is a real number', Number.isFinite(fallPhase(1, [0, 1], 8000, 3000).bandT), true)
eq('no bands at all still answers', fallPhase(500, [], 8000, 3000).band, 0)

// the whole point: the coordinate is bounded, so float32 never runs out
eq('the phase wraps', fallPhase(3500, S, 8000, 3000).phase, 500)
eq('ten minutes in, the phase is still small', fallPhase(600000, S, 8000, 3000).phase, 0)
eq(
  'and matches ten seconds in, one period apart',
  fallPhase(10000, S, 8000, 3000).phase,
  fallPhase(13000, S, 8000, 3000).phase
)

console.log(failed === 0 ? 'all passed' : `${failed} failed`)
if (failed > 0) process.exit(1)
