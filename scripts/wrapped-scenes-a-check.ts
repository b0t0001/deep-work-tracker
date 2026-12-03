/**
 * Exercises `src/shared/wrappedScenes/output.ts`, the figures behind the
 * output slide's unit scenes, on fixtures totalled by hand.
 *
 *   npx esbuild scripts/wrapped-scenes-a-check.ts --bundle --platform=node --format=esm --outfile=<tmp>/a.mjs
 *   node <tmp>/a.mjs
 *
 * Always exits 0; a failure is a line.
 */
import { markPlan, unitOutput } from '../src/shared/wrappedScenes/output'
import type { SessionRow } from '../src/shared/analytics'

let passed = 0
let total = 0

function eq(name: string, actual: unknown, expected: unknown): void {
  total += 1
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) passed += 1
  console.log(
    ok
      ? `  ok   ${name}`
      : `  FAIL ${name} -- expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
  )
}

function row(task: string | null, unit: string | null, quantity: number | null): SessionRow {
  return {
    date: '2026-03-01',
    project: 'HW',
    task,
    plannedS: 1800,
    runningS: 1500,
    laps: 1,
    source: 'app',
    hour: 9,
    unit,
    quantity
  }
}

const rows: SessionRow[] = [
  row('Essay draft', 'words', 500),
  row('Essay draft', 'Words', 300), // case and plural collapse into one unit
  row('  Cover letter ', 'word', 800), // trimmed: ties Essay draft at 800, sorts after by name
  row('Blog', 'word', 120),
  row(null, 'words', 50), // counts in the totals, has no name to show
  row('Problem set', 'questions', 12),
  row('Problem set', 'question', 8),
  row('Skipped', 'words', null), // no quantity: not a session of output
  row('Zero', 'words', 0),
  row('Notes', 'words reviewed', 40) // a phrase is its own unit
]

console.log('unitOutput')
const words = unitOutput(rows, 'word')
// 500 + 300 + 800 + 120 + 50 = 1,770 over five sessions
eq('words: quantity', words.quantity, 1770)
eq('words: sessions', words.sessions, 5)
eq('words: tasks, biggest first, ties by name', words.tasks, [
  { task: 'Cover letter', quantity: 800 },
  { task: 'Essay draft', quantity: 800 },
  { task: 'Blog', quantity: 120 }
])
const qs = unitOutput(rows, 'question')
eq('questions: 12 + 8', [qs.quantity, qs.sessions], [20, 2])
eq('a phrase stays whole', unitOutput(rows, 'words reviewed').quantity, 40)
eq('a unit nobody used', unitOutput(rows, 'slide'), { quantity: 0, sessions: 0, tasks: [] })

console.log('')
console.log('markPlan')
eq('under the cap: one mark a unit', markPlan(20, 360), { marks: 20, per: 1 })
eq('over the cap: 1,800 / 360 = 5 each', markPlan(1800, 360), { marks: 360, per: 5 })
eq('a fraction rounds up to a whole mark', markPlan(2.5, 10), { marks: 3, per: 2.5 / 3 })
eq('nothing to draw', markPlan(0, 10), { marks: 0, per: 0 })

console.log('')
console.log(`${passed}/${total} passed`)
