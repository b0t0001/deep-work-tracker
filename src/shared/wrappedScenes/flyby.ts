/**
 * The figures behind the heatmap flyby (the `bigday` slide): the year's
 * calendar laid out as a city, one block per day, a column per week (Monday
 * first, as `weekOf` keys weeks) and a row per weekday, as tall as that day's
 * hours. The hero is the slide's day, `ranked(dayHours(rows))[0]`.
 */
import { dateOf, dayHours, dayNumber, ranked, weekOf } from '../insightKit'
import { rowsOfYear } from '../wrapped'
import type { SessionRow } from '../analytics'

export interface Block {
  date: string
  /** Weeks since the week holding January 1. */
  week: number
  /** 0 Monday to 6 Sunday. */
  weekday: number
  hours: number
}

export interface City {
  /** Every day of the year, January 1 first; a day with no work has 0 hours. */
  blocks: Block[]
  weeks: number
  /** Index into `blocks` of the biggest day. */
  hero: number
}

export function yearCity(rows: readonly SessionRow[], year: number): City | null {
  const hours = dayHours(rowsOfYear(rows, year))
  const best = ranked(hours)[0]
  if (best === undefined) return null
  const firstWeek = dayNumber(weekOf(`${year}-01-01`))
  const first = dayNumber(`${year}-01-01`)
  const last = dayNumber(`${year}-12-31`)
  const blocks: Block[] = []
  for (let n = first; n <= last; n += 1) {
    const date = dateOf(n)
    blocks.push({
      date,
      week: Math.floor((n - firstWeek) / 7),
      weekday: (n - firstWeek) % 7,
      hours: hours.get(date) ?? 0
    })
  }
  return {
    blocks,
    weeks: blocks[blocks.length - 1].week + 1,
    hero: blocks.findIndex((b) => b.date === best[0])
  }
}
