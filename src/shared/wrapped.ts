/**
 * The year in review: "add a 'spotify wrapped' thing that gives a fun
 * breakdown of my working stats for this year. make it expire by the end of
 * every year."
 *
 * Pure, and almost all of it is `insightKit` helpers rather than new maths -
 * the insights card already totals hours by key, ranks them, finds runs of
 * worked days and folds plural units, and a second copy of any of that would
 * be a second set of numbers to disagree with the rest of the tab.
 *
 * The rules in `insightKit` apply here too: exact figures, no comparison
 * under 20%, never a zero, and a rate only ever within one unit.
 */
import { courseFrom } from './courses'
import { verbFor } from './facts'
import {
  hoursOf,
  dayHours,
  foldUnits,
  hasPlan,
  longestRun,
  medianOf,
  moved,
  monthName,
  num1,
  plural,
  ranked,
  runsOf,
  sumBy
} from './insightKit'
import type { SessionRow } from './analytics'

/**
 * December only, and always the year it is December of.
 *
 * One function so the rule is in one place: the user may well ask for it all
 * year, and that is then a one-line change with a check already around it.
 * The date is the local calendar date the app uses everywhere (`YYYY-MM-DD`),
 * never `Date.now()`, so a session logged at 11pm and this card agree about
 * what day it is.
 */
export function wrappedYear(today: string): number | null {
  const [year, month] = today.split('-')
  return month === '12' ? Number(year) : null
}

/** Rows of one calendar year, which is all any slide ever reads. */
export function rowsOfYear(rows: readonly SessionRow[], year: number): SessionRow[] {
  const prefix = `${year}-`
  return rows.filter((r) => r.date.startsWith(prefix))
}

export interface SlideRow {
  label: string
  value: string
  /** 0-1, for the bar drawn behind the row. */
  share: number
}

export interface Slide {
  id: string
  /** The one huge thing on the slide. */
  headline: string
  /** The sentence it completes. */
  caption: string
  /** The numbers it rests on, so it can be checked rather than trusted. */
  detail?: string
  /** A top-five list, for the slides that are one. */
  rows?: SlideRow[]
}

/** The bare noun. `plural` includes the count, which is wrong where the
    count is the headline beside it. */
function word(n: number, w: string): string {
  return `${w}${n === 1 ? '' : 's'}`
}

/*
 * Hours the way the Analytics header already writes them: one decimal under a
 * hundred, whole above it. `num1` drops a trailing zero, which put `5 h` and
 * `5.5 h` in one sentence.
 *
 * shortcut: this repeats `hoursLabel` in Dashboard.tsx rather than sharing it;
 * move it here if a third caller ever wants it.
 */
function h(hours: number): string {
  return hours >= 100 ? Math.round(hours).toLocaleString() : hours.toFixed(1)
}

/** `12/25` the way the rest of the app writes a date. */
function dayLabel(date: string): string {
  const [, m, d] = date.split('-')
  return `${m}/${d}`
}

/**
 * Every slide the year can support, in order.
 *
 * A slide whose data is missing is left out rather than shown empty - the
 * first December of a new install should give a short, true story rather than
 * ten cards of em dashes.
 */
export function buildWrapped(all: readonly SessionRow[], year: number, minSessions = 5): Slide[] {
  const rows = rowsOfYear(all, year)
  if (rows.length < minSessions) return []

  const slides: Slide[] = []
  const hours = hoursOf(rows)
  const days = dayHours(rows)

  slides.push({
    id: 'hours',
    headline: `${h(hours)} h`,
    caption: `of deep work in ${year}`,
    detail: `${plural(rows.length, 'session')} across ${plural(days.size, 'day')}`
  })

  const projects = ranked(sumBy(rows, (r) => r.project))
  if (projects.length > 0) {
    const top = projects.slice(0, 5)
    const most = top[0][1]
    slides.push({
      id: 'projects',
      headline: top[0][0],
      caption: `took more of your year than anything else`,
      detail: `${h(most)} h of ${h(hours)} h`,
      rows: top.map(([name, hrs]) => ({
        label: name,
        value: `${h(hrs)} h`,
        share: most > 0 ? hrs / most : 0
      }))
    })
  }

  // Biggest month and biggest day are totals, not claims about *when* you
  // work - so unlike a weekday pattern they read every row, the way records
  // and streaks do.
  const months = ranked(sumBy(rows, (r) => r.date.slice(0, 7)))
  if (months.length > 1) {
    slides.push({
      id: 'month',
      headline: monthName(months[0][0]).split(' ')[0],
      caption: 'was your biggest month',
      detail: `${h(months[0][1])} h, against ${h(hours / months.length)} h in an average month this year`
    })
  }

  const byHours = ranked(days)
  if (byHours.length > 0) {
    const [date, best] = byHours[0]
    const count = rows.filter((r) => r.date === date).length
    slides.push({
      id: 'bigday',
      headline: `${h(best)} h`,
      caption: `in one day, on ${dayLabel(date)}`,
      detail: `${plural(count, 'session')}, your longest day of the year`
    })
  }

  const run = longestRun(runsOf(days.keys()))
  if (run !== null && run.length > 1) {
    slides.push({
      id: 'streak',
      headline: `${run.length}`,
      caption: `${word(run.length, 'day')} in a row`,
      detail: `${dayLabel(run.from)} to ${dayLabel(run.to)}, your longest streak of ${year}`
    })
  }

  // One unit only, which is the rule: quantities in different units are
  // different quantities and are never added together.
  const folded = foldUnits(rows.filter((r) => r.quantity !== null && r.quantity > 0))
  const units = ranked(
    sumBy(
      folded,
      (r) => r.unit,
      (r) => r.quantity ?? 0
    )
  )
  if (units.length > 0) {
    const [unit, qty] = units[0]
    const tasks = folded.filter((r) => r.unit === unit).map((r) => r.task ?? '')
    const verb = verbFor(unit, tasks)
    slides.push({
      id: 'output',
      headline: Number(qty.toFixed(2)).toLocaleString(),
      caption: `${word(qty, unit)}${verb === '' ? '' : ` ${verb}`}`,
      detail: `across ${folded.filter((r) => r.unit === unit).length.toLocaleString()} sessions`
    })
  }

  const courses = ranked(sumBy(rows, (r) => courseFrom(r.task)))
  if (courses.length > 0) {
    slides.push({
      id: 'course',
      headline: courses[0][0],
      caption: 'was the course you put the most into',
      detail: `${h(courses[0][1])} h${courses.length > 1 ? `, ahead of ${courses[1][0]} at ${h(courses[1][1])} h` : ''}`
    })
  }

  const planned = rows.filter(hasPlan)
  if (planned.length >= minSessions) {
    const lengths = ranked(
      sumBy(
        planned,
        (r) => String(Math.round(r.plannedS / 60)),
        () => 1
      )
    )
    const favourite = Number(lengths[0][0])
    slides.push({
      id: 'timer',
      headline: `${favourite} min`,
      caption: 'was the timer you reached for most',
      detail: `${lengths[0][1].toLocaleString()} of ${planned.length.toLocaleString()} runs, and a typical run went ${num1(medianOf(planned.map((r) => r.runningS / 60)))} min`
    })
  }

  // Only when it moved by the 20% the insight rules ask for, and never from
  // or to a zero: "don't have a +0% bro that's sad", and a first year has
  // nothing before it to compare against.
  const before = hoursOf(rowsOfYear(all, year - 1))
  if (before > 0 && hours > 0 && moved(hours, before)) {
    const up = hours > before
    slides.push({
      id: 'vslast',
      headline: `${up ? '+' : '-'}${Math.round(Math.abs(hours / before - 1) * 100)}%`,
      caption: `${up ? 'more' : 'less'} than you worked in ${year - 1}`,
      detail: `${h(hours)} h this year against ${h(before)} h last`
    })
  }

  slides.push({
    id: 'closing',
    headline: `${h(hours)} h`,
    caption: `That was ${year}.`,
    detail: `${plural(rows.length, 'session')}, ${days.size.toLocaleString()} days worked, ${plural(projects.length, 'project')}`
  })

  return slides
}
