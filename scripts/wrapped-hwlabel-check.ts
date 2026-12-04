/**
 * Does a `projects` label travel as smoothly as the head it belongs to?
 *
 * The user, 12/04/2026: *"the hw slide looks awesome but whenever the path has
 * a turn the callout around it jerks instead of traveling smoothly"*. A jerk
 * is a frame-to-frame jump, and nothing about it can be seen in a capture or
 * read off the markup - a label is a GL quad, so the only way to know is to
 * sample every frame and look at the deltas.
 *
 * So this drives the real slide in the shoot harness and reads the boxes out
 * of the page through CDP. `layoutLabels` fills `window.__raceProbe` when it
 * exists, and only a check ever defines it.
 *
 *   npx esbuild scripts/wrapped-hwlabel-check.ts --bundle --platform=node \
 *     --format=cjs --target=node22 --outfile=out/checks/hwlabel.js
 *   node out/checks/hwlabel.js --csv "<backup csv>" [--hold 45] [--size 1150x700,1900x1000]
 *
 * Reported per label: the largest single-frame move of its box, the head's own
 * move in that same frame, and the largest amount by which the box outran the
 * head. A label's box is not rigidly pinned to its head - it also swings with
 * the direction of travel - so a small excess is expected; `BUDGET` is what a
 * turn can legitimately cost at the easing rate the scene uses.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Slide index of `projects` in the 13 the 11-30 backup supports. */
const SLIDE = 2
/** A box may outrun its head by this much in one frame: the turn's own cost. */
const BUDGET = 28

const arg = (name: string): string | null => {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? null : (process.argv[i + 1] ?? null)
}

interface Target {
  type: string
  url: string
  webSocketDebuggerUrl?: string
}

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

/** One CDP connection, held open: `Runtime.evaluate` and nothing else. */
class Page {
  private readonly ws: WebSocket
  private id = 0
  private readonly waiting = new Map<number, (r: unknown) => void>()

  private constructor(ws: WebSocket) {
    this.ws = ws
    ws.addEventListener('message', (e) => {
      const msg = JSON.parse(String((e as MessageEvent).data)) as { id?: number; result?: unknown }
      if (msg.id === undefined) return
      this.waiting.get(msg.id)?.(msg.result)
      this.waiting.delete(msg.id)
    })
  }

  static async open(url: string): Promise<Page> {
    const ws = new WebSocket(url)
    await new Promise<void>((done, fail) => {
      ws.addEventListener('open', () => done(), { once: true })
      ws.addEventListener('error', () => fail(new Error(`cannot reach ${url}`)), { once: true })
    })
    return new Page(ws)
  }

  send(method: string, params: unknown): Promise<unknown> {
    const id = ++this.id
    const out = new Promise<unknown>((done) => this.waiting.set(id, done))
    this.ws.send(JSON.stringify({ id, method, params }))
    return out
  }

  async evaluate<T>(expression: string): Promise<T | null> {
    const r = (await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true
    })) as { result?: { value?: T } } | undefined
    return r?.result?.value ?? null
  }

  close(): void {
    this.ws.close()
  }
}

interface Row {
  label: number
  frames: number
  worstBox: number
  headThen: number
  worstExcess: number
  over: number
  /** Of the worst frame: how much of the move the bare anchor accounts for. */
  anchorThen: number
  worstAnchor: number
  /** Of the worst frame: the move split across and down, which pass is which. */
  worstAt: string
}

/** The probe's stride: hx, hy, dx, anchor l, box l, box top. */
const W = 6

/**
 * `rows` is one entry a frame: `[t, ...W numbers a label]`, with NaN for a
 * label the camera could not see. Labels are compared only across frames where
 * the same label was drawn in both, since a label appearing is not a label
 * moving.
 */
export function deltas(rows: readonly number[][], labels: number): Row[] {
  const out: Row[] = []
  for (let i = 0; i < labels; i++) {
    const row: Row = {
      label: i,
      frames: 0,
      worstBox: 0,
      headThen: 0,
      worstExcess: 0,
      over: 0,
      anchorThen: 0,
      worstAnchor: 0,
      worstAt: ''
    }
    const at = 1 + i * W
    for (let f = 1; f < rows.length; f++) {
      const a = rows[f - 1]
      const b = rows[f]
      if (a === undefined || b === undefined) continue
      let bad = false
      for (let k = 0; k < W; k++) {
        if (!Number.isFinite(a[at + k]) || !Number.isFinite(b[at + k])) bad = true
      }
      if (bad) continue
      row.frames++
      const dHead = Math.hypot(b[at] - a[at], b[at + 1] - a[at + 1])
      const dBox = Math.hypot(b[at + 4] - a[at + 4], b[at + 5] - a[at + 5])
      const dAnchor = Math.abs(b[at + 3] - a[at + 3])
      if (dBox > row.worstBox) {
        row.worstBox = dBox
        row.headThen = dHead
        row.anchorThen = dAnchor
        row.worstAt =
          `t=${(b[0] ?? 0).toFixed(2)} dl=${(b[at + 4] - a[at + 4]).toFixed(1)}` +
          ` dtop=${(b[at + 5] - a[at + 5]).toFixed(1)} dx=${a[at + 2].toFixed(2)}>${b[at + 2].toFixed(2)}` +
          ` l=${a[at + 4].toFixed(0)}>${b[at + 4].toFixed(0)} top=${a[at + 5].toFixed(0)}>${b[at + 5].toFixed(0)}`
      }
      if (dBox - dHead > row.worstExcess) row.worstExcess = dBox - dHead
      if (dAnchor - dHead > row.worstAnchor) row.worstAnchor = dAnchor - dHead
      if (dBox - dHead > BUDGET) row.over++
    }
    out.push(row)
  }
  return out
}

async function measure(size: string, csv: string, hold: number, port: number): Promise<Row[]> {
  const out = mkdtempSync(join(tmpdir(), 'hwlabel-'))
  // The binary, not `npx electron` through a shell: a shell concatenates the
  // arguments, and the backup's path has spaces in it.
  const exe = join(
    'node_modules',
    'electron',
    'dist',
    process.platform === 'win32' ? 'electron.exe' : 'electron'
  )
  const child = spawn(
    exe,
    [
      'out/shoot/index.js',
      '--live',
      '--csv',
      csv,
      '--out',
      out,
      '--wrapped-at',
      String(SLIDE),
      '--times',
      String((hold + 25) * 1000),
      '--size',
      size,
      `--remote-debugging-port=${port}`
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  )
  child.stdout.on('data', (d: Buffer) => process.stdout.write(`    ${String(d)}`))
  child.stderr.on('data', (d: Buffer) => process.stdout.write(`    ! ${String(d)}`))

  let page: Page | null = null
  try {
    // The window is created, loaded and stepped to the slide by the harness;
    // the probe only has to exist before the slide's first layout, and a page
    // that navigates loses it, so it is set again on every poll.
    for (let i = 0; i < 300 && page === null; i++) {
      await wait(400)
      try {
        const list = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as Target[]
        const t = list.find((x) => x.type === 'page' && x.url.includes('index.html'))
        if (t?.webSocketDebuggerUrl !== undefined) page = await Page.open(t.webSocketDebuggerUrl)
      } catch {
        /* the port is not listening yet */
      }
    }
    if (page === null) throw new Error('no page target; did electron start?')
    const p = page
    let seen = 0
    for (let i = 0; i < 400 && seen < 60; i++) {
      await wait(300)
      seen = (await p.evaluate<number>('(window.__raceProbe ??= []).length')) ?? 0
    }
    if (seen < 60) throw new Error('the projects slide never laid out any labels')
    await wait(hold * 1000)
    const rows = (await p.evaluate<number[][]>('window.__raceProbe')) ?? []
    const labels = Math.max(0, Math.round(((rows[rows.length - 1]?.length ?? 1) - 1) / W))
    console.log(`  ${size}: ${rows.length} frames, ${labels} labels`)
    const dump = arg('dump')
    if (dump !== null) writeFileSync(`${dump}-${size}.json`, JSON.stringify(rows))
    return deltas(rows, labels)
  } finally {
    page?.close()
    child.kill()
    rmSync(out, { recursive: true, force: true })
  }
}

/** The arithmetic, on inputs a real run cannot produce. */
function selfCheck(): void {
  const fails: string[] = []
  const ok = (what: string, got: unknown, want: unknown): void => {
    if (JSON.stringify(got) !== JSON.stringify(want)) fails.push(`${what}: ${got} not ${want}`)
  }
  /** One label's frame: head at (hx, hy), direction dx, anchor and box at l. */
  const f = (hx: number, hy: number, l: number): number[] => [0, hx, hy, 1, l, l, hy]
  ok('empty', deltas([], 0), [])
  ok('no labels', deltas([[1], [2]], 0), [])
  ok('one frame', deltas([f(0, 0, 0)], 1).map((r) => r.frames) as unknown, [0])
  // A box that keeps pace with its head - `f` puts its top on `hy`, so its
  // left has to move with `hx` too - and so has no excess over it.
  const paced = deltas([f(0, 0, 10), f(3, 4, 13), f(6, 8, 16)], 1)
  ok('paced frames', paced[0].frames, 2)
  ok('paced excess', Math.round(paced[0].worstExcess), 0)
  // A still head and a box that teleports: all of it is excess, and the anchor
  // moved with it, so the anchor is what to fix.
  const jump = deltas([f(0, 0, 0), f(0, 0, 150)], 1)
  ok('jump excess', Math.round(jump[0].worstExcess), 150)
  ok('jump anchor', Math.round(jump[0].worstAnchor), 150)
  ok('jump over budget', jump[0].over, 1)
  // A still anchor and a box that teleports: one of the clearing passes did it.
  const pass = deltas(
    [
      [0, 0, 0, 1, 5, 0, 0],
      [0, 0, 0, 1, 5, 150, 0]
    ],
    1
  )
  ok('pass excess', Math.round(pass[0].worstExcess), 150)
  ok('pass anchor', Math.round(pass[0].worstAnchor), 0)
  // A label the camera could not see is not a label that moved.
  const gap = deltas([f(0, 0, 0), [0, NaN, NaN, NaN, NaN, NaN, NaN], f(0, 0, 400)], 1)
  ok('dropped frames', gap[0].frames, 0)
  ok('dropped excess', gap[0].worstExcess, 0)
  if (fails.length > 0) {
    for (const f of fails) console.log(`  FAIL ${f}`)
    process.exitCode = 1
  }
  console.log(`  arithmetic: ${fails.length === 0 ? 'ok' : `${fails.length} failed`}`)
}

async function main(): Promise<void> {
  selfCheck()
  const csv = arg('csv')
  if (csv === null) {
    console.log('  no --csv: arithmetic only')
    return
  }
  const hold = Number(arg('hold') ?? 45)
  const sizes = (arg('size') ?? '1150x700,1900x1000,2560x1440').split(',')
  // A run that was killed can still be holding the last port; pick a fresh one.
  let port = 9400 + Math.floor(Math.random() * 400)
  let worst = 0
  for (const size of sizes) {
    const rows = await measure(size, csv, hold, port++)
    console.log(
      '    label  frames  worst box move  head then  anchor then  worst excess  anchor excess  over budget'
    )
    for (const r of rows) {
      console.log(
        `    ${r.label}      ${String(r.frames).padStart(6)}  ${r.worstBox.toFixed(1).padStart(14)}  ${r.headThen.toFixed(1).padStart(9)}  ${r.anchorThen.toFixed(1).padStart(11)}  ${r.worstExcess.toFixed(1).padStart(12)}  ${r.worstAnchor.toFixed(1).padStart(13)}  ${String(r.over).padStart(11)}`
      )
      if (r.worstAt !== '') console.log(`           ${r.worstAt}`)
      worst = Math.max(worst, r.worstExcess)
    }
  }
  console.log(`  worst excess anywhere: ${worst.toFixed(1)} px (budget ${BUDGET})`)
  if (worst > BUDGET) process.exitCode = 1
}

void main()
