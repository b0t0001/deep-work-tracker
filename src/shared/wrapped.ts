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
import { pluralUnit, verbFor } from './facts'
import { INSIGHT_MIN } from './insights'
import {
  FLEXIBLE_ONLY,
  WEEKDAYS,
  hourWindow,
  hoursOf,
  dayHours,
  flexibleRows,
  foldUnits,
  hasPlan,
  longestRun,
  medianOf,
  moved,
  monthName,
  num1,
  plural,
  quoted,
  ranked,
  runsOf,
  scheduledProjects,
  sumBy,
  weekOf,
  weekdayOf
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

  /*
   * Where the year started. A favourite shape of the user's - *"love the
   * 'this is what you did 2 years ago'"* - so the date is the headline and
   * the detail carries what the session actually was.
   */
  const ordered = [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  const start = ordered[0]
  slides.push({
    id: 'first',
    // The task, not the date: "01/01 was where 2026 started" is true of every year.
    headline: start.task ?? start.project ?? 'Unlabelled',
    caption: `was your first session of ${year}`,
    detail: `${start.task === null ? '' : `${start.project ?? 'Unlabelled'}, `}${dayLabel(start.date)}, ${num1(start.runningS / 60)} min`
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

  /*
   * Projects whose first session anywhere in the history falls in this year,
   * which is why this reads `all` and not `rows`: a project worked on since
   * 2023 is not new because it appears in December.
   */
  const firstSeen = new Map<string, string>()
  for (const r of all) {
    if (r.project === null) continue
    const seen = firstSeen.get(r.project)
    if (seen === undefined || r.date < seen) firstSeen.set(r.project, r.date)
  }
  const fresh = new Set([...firstSeen].filter(([, d]) => d.startsWith(`${year}-`)).map(([p]) => p))
  if (fresh.size > 0) {
    const biggest = projects.find(([p]) => fresh.has(p))
    slides.push({
      id: 'newprojects',
      headline: `${fresh.size}`,
      caption: `new ${word(fresh.size, 'project')} this year`,
      detail:
        biggest === undefined
          ? [...fresh].join(', ')
          : `the biggest was ${biggest[0]} at ${h(biggest[1])} h`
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

  /*
   * The average is over the weeks that had work in them, not over 52, and the
   * detail says so rather than letting "average week" cover both.
   */
  const weeks = ranked(sumBy(rows, (r) => weekOf(r.date)))
  if (weeks.length > 1) {
    const [monday, best] = weeks[0]
    slides.push({
      id: 'week',
      headline: `${h(best)} h`,
      caption: 'was your biggest week',
      detail: `the week of ${dayLabel(monday)}, against ${h(hours / weeks.length)} h in an average week you worked`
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

  /*
   * The longest session, unless it **is** the biggest day.
   *
   * On the real 2026 both read `15.0 h` on 01/17, because that day was one
   * session - two cards in a row carrying the same figure, which is the rule
   * against restating another panel applied inside the story. Comparing the
   * formatted figures rather than the seconds is deliberate: what must not
   * repeat is what the slide says, and 14.96 h and 15.04 h both say 15.0 h.
   * Under an hour is not a longest session worth a card either.
   */
  const longest = ordered.reduce((a, b) => (b.runningS > a.runningS ? b : a))
  const biggestDay = byHours.length > 0 ? byHours[0][1] : 0
  if (longest.runningS >= 3600 && h(longest.runningS / 3600) !== h(biggestDay)) {
    slides.push({
      id: 'longest',
      headline: `${h(longest.runningS / 3600)} h`,
      caption: 'was your longest single session',
      detail: `${longest.project ?? 'Unlabelled'}${longest.task === null ? '' : `, ${quoted(longest.task)}`}, on ${dayLabel(longest.date)}`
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

  /*
   * A pattern of *when* reads flexible work only - *"no shit that's when i
   * scheduled JPL to happen"* - and must clear `weekdayLift` above an average
   * day of the week before it is a pattern at all. The detail names both.
   */
  const flexible = flexibleRows(rows, scheduledProjects(all))
  const flexHours = hoursOf(flexible)
  const weekdays = ranked(sumBy(flexible, (r) => WEEKDAYS[weekdayOf(r.date)]))
  if (weekdays.length > 1 && flexHours >= INSIGHT_MIN.weekdayHours) {
    const [name, best] = weekdays[0]
    const mean = flexHours / 7
    if (best >= mean * (1 + INSIGHT_MIN.weekdayLift)) {
      slides.push({
        id: 'weekday',
        headline: name,
        caption: 'was the day you got the most done',
        detail: `${h(best)} h against ${h(mean)} h on an average day of the week, ${FLEXIBLE_ONLY}`
      })
    }
  }

  /*
   * Time of day is app-timed rows only, and it says "worked most" rather than
   * "worked best": the card cannot tell a productive hour from a long one.
   * The peak two hours must hold `peakShare` of the timed hours, because a
   * flat day has no peak to name.
   */
  const timed = rows.filter((r) => r.source === 'app' && r.hour !== null)
  const timedDays = new Set(timed.map((r) => r.date))
  if (timed.length >= INSIGHT_MIN.timedSessions && timedDays.size >= INSIGHT_MIN.timedDays) {
    const perHour = new Array<number>(24).fill(0)
    for (const r of timed) perHour[r.hour as number] += r.runningS / 3600
    const timedHours = perHour.reduce((a, b) => a + b, 0)
    let peakStart = 0
    let peak = -1
    for (let i = 0; i < 24; i += 1) {
      const pair = perHour[i] + perHour[(i + 1) % 24]
      if (pair > peak) {
        peak = pair
        peakStart = i
      }
    }
    if (timedHours > 0 && peak / timedHours >= INSIGHT_MIN.peakShare) {
      slides.push({
        id: 'peak',
        headline: hourWindow(peakStart),
        caption: 'was when you worked most',
        detail: `${Math.round((peak / timedHours) * 100)}% of the ${h(timedHours)} h this app timed, over ${plural(timed.length, 'session')}`
      })
    }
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
    const sessions = folded.filter((r) => r.unit === unit).length.toLocaleString()
    /*
     * The five kinds of output behind the headline one - and **the bars are
     * hours, not quantities**. A bar scaled across units would put 97,679
     * words beside 2,000 questions and imply the first was fifty times the
     * work; the hours each took are the one thing about them that is
     * comparable, and the detail says that is what is drawn.
     *
     * There is deliberately no slide headlining how many units there are:
     * the real year has 103 of them, because a unit is free text, and
     * "103 kinds of work" is a fact about the typing rather than the work.
     */
    const qtyOf = new Map(units)
    const byHours = ranked(
      sumBy(
        folded.filter((r) => r.unit !== null && (r.quantity ?? 0) > 0),
        (r) => r.unit,
        (r) => r.runningS / 3600
      )
    ).slice(0, 5)
    const most = byHours[0]?.[1] ?? 0
    slides.push({
      id: 'output',
      headline: Number(qty.toFixed(2)).toLocaleString(),
      caption: `${word(qty, unit)}${verb === '' ? '' : ` ${verb}`}`,
      detail:
        byHours.length > 1
          ? `across ${sessions} sessions; the bars are the hours each kind took, never the counts`
          : `across ${sessions} sessions`,
      rows:
        byHours.length > 1
          ? byHours.map(([u, hrs]) => {
              const n = qtyOf.get(u) ?? 0
              return {
                label: pluralUnit(u, n),
                value: Number(n.toFixed(2)).toLocaleString(),
                share: most > 0 ? hrs / most : 0
              }
            })
          : undefined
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

  /*
   * An equivalence of the kind the user liked - *"i did NOT know that about 82
   * wtf"* - and the rule that came with it: state the basis, so the figure can
   * be checked rather than taken. Eight hours is a working day, named in the
   * detail rather than assumed.
   */
  const workdays = hours / 8
  if (workdays >= 2) {
    slides.push({
      id: 'equivalent',
      headline: num1(workdays),
      caption: `eight-hour ${word(workdays, 'workday')} of focus`,
      detail: `${h(hours)} h in all, at 8 h a day`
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
