/**
 * Figures for the output slide's unit scenes (`scenes/output-<unit>.ts`).
 *
 * Each scene reads one unit only - rates and counts are never mixed across
 * units - matched through `unitKey`, the same collapse of case and plural the
 * rest of the app ranks units by, so `Words` and `word` are one unit.
 */
import type { SessionRow } from '../analytics'
import { unitKey } from '../constellation'

export interface UnitTask {
  task: string
  quantity: number
}

export interface UnitOutput {
  /** Everything produced in the unit. */
  quantity: number
  /** Sessions that recorded some of it. */
  sessions: number
  /** The tasks behind it, most produced first, ties by name. Unnamed sessions count in the totals only. */
  tasks: UnitTask[]
}

export function unitOutput(rows: readonly SessionRow[], key: string): UnitOutput {
  let quantity = 0
  let sessions = 0
  const byTask = new Map<string, number>()
  for (const r of rows) {
    if (r.unit === null || r.quantity === null || r.quantity <= 0) continue
    if (unitKey(r.unit) !== key) continue
    quantity += r.quantity
    sessions += 1
    const task = (r.task ?? '').trim()
    if (task !== '') byTask.set(task, (byTask.get(task) ?? 0) + r.quantity)
  }
  const tasks = [...byTask]
    .map(([task, q]) => ({ task, quantity: q }))
    .sort((a, b) => b.quantity - a.quantity || (a.task < b.task ? -1 : a.task > b.task ? 1 : 0))
  return { quantity, sessions, tasks }
}

/**
 * How many things to draw for a quantity, at most `cap`: one per unit while it
 * fits, otherwise `cap`, each then standing for `per` units.
 */
export function markPlan(quantity: number, cap: number): { marks: number; per: number } {
  if (!(quantity > 0) || cap < 1) return { marks: 0, per: 0 }
  const marks = Math.min(cap, Math.ceil(quantity))
  return { marks, per: quantity / marks }
}
