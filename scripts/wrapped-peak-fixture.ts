/**
 * Writes a copy of a backup CSV with enough app-timed 2026 sessions, all
 * started between 10 and 11 PM local time, for Wrapped to emit its `peak`
 * slide (which needs `INSIGHT_MIN.timedSessions`, `timedDays` and
 * `peakShare`). The real backup produces no peak slide; this is only for
 * capturing the peak scene in the shoot harness. The source is never written.
 *
 *   npx esbuild scripts/wrapped-peak-fixture.ts --bundle --platform=node --format=cjs --outfile=out/checks/peak-fixture.js
 *   node out/checks/peak-fixture.js <backup.csv> <out.csv>
 *
 * Times are built from local dates on the machine that runs it, which is the
 * machine that runs the harness, so the hours land where the slide reads them.
 */
import { readFileSync, writeFileSync } from 'node:fs'

const [source, target] = process.argv.slice(2)
if (!source || !target || source === target) {
  console.error('usage: peak-fixture <backup.csv> <out.csv> (two different paths)')
  process.exit(1)
}

const lines = readFileSync(source, 'utf8').split('\n')
const at = lines.findIndex((l) => l.startsWith('#'))
const added: string[] = []
for (let i = 0; i < 40; i += 1) {
  // October 1 to November 9, one a night, 10:05 to 10:45 PM, 80 to 115 minutes.
  const start = new Date(2026, 9, 1 + i, 22, 5 + (i % 5) * 10)
  const running = (80 + ((i * 7) % 36)) * 60
  const end = new Date(start.getTime() + running * 1000)
  const date = `2026-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`
  added.push(
    [
      900001 + i,
      date,
      start.toISOString(),
      end.toISOString(),
      5400,
      running,
      'HW',
      '',
      'MATH 1410',
      'finished_early',
      '',
      '',
      '',
      0,
      '',
      '',
      '',
      'app',
      '',
      1
    ].join(',')
  )
}
lines.splice(at === -1 ? lines.length : at, 0, ...added)
writeFileSync(target, lines.join('\n'))
console.log(`${added.length} app sessions added -> ${target}`)
