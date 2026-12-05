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
eq('they are shares of the whole fall', Number(shares.reduce((a, b) => a + b, 0).toFixed(9)), 1)
// 1,007 / 229 = 4.397: the 4.4x the slide's headline states, which is built from
// yearlyHours independently, so this is what keeps picture and sentence together
eq('the last band over the first is the headline', Number((shares[3] / shares[0]).toFixed(1)), 4.4)
eq('a year that fell back is a shorter band, never smoothed', shares[3] < shares[2], true)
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

/*
 * The real history, worked out by hand: 229 + 546 + 1,070 + 1,007 = 2,852 h.
 * Over an 8,000 ms traverse a band lasts its hours / 2,852 of that, so the
 * boundaries fall at the running totals:
 *   229 / 2,852 x 8,000 =  642.4 ms   (band 0 ends)
 *   775 / 2,852 x 8,000 = 2,173.9 ms  (band 1 ends)
 * 1,845 / 2,852 x 8,000 = 5,175.3 ms  (band 2 ends; band 3 holds after)
 * The even `S` above cannot tell a fall that honours the shares from one that
 * ignores them, so these pin the one data channel the slide has: a band's
 * duration is its year's hours.
 */
const T = (t: number): number => fallPhase(t, shares, 8000, 3000).band
eq('real history: 600 ms is still 2023', T(600), 0)
eq('real history: 700 ms is 2024', T(700), 1)
eq('real history: 2,100 ms is still 2024', T(2100), 1)
eq('real history: 2,200 ms is 2025', T(2200), 2)
eq('real history: 5,100 ms is still 2025', T(5100), 2)
eq('real history: 5,200 ms is 2026', T(5200), 3)
// halfway through 2024 is (229 + 546 / 2) / 2,852 x 8,000 = 1,408.1066 ms, so bandT is exactly 0.5
eq(
  'real history: halfway through 2024 reads 0.5',
  Number(fallPhase((502 / 2852) * 8000, shares, 8000, 3000).bandT.toFixed(6)),
  0.5
)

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
