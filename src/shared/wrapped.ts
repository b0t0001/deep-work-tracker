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
import { unitKey } from './constellation'
import { courseFrom } from './courses'
import { pluralUnit, verbFor } from './facts'
import { INSIGHT_MIN } from './insights'
import {
  FLEXIBLE_ONLY,
  dateOf,
  dayNumber,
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

/**
 * Hours in every tracked year, from the first year with work up to `year`.
 *
 * A year in the middle with nothing in it is still a year, so it keeps its
 * place with a zero - a tree that put on no measurable wood still has that
 * season between the rings either side of it, and dropping it would make the
 * ring count disagree with the span of the history.
 */
export function yearlyHours(all: readonly SessionRow[], year: number): Array<[number, number]> {
  const by = sumBy(all, (r) => r.date.slice(0, 4))
  const years = [...by.keys()].map(Number).filter((y) => y <= year && Number.isFinite(y))
  if (years.length === 0) return []
  const out: Array<[number, number]> = []
  for (let y = Math.min(...years); y <= year; y++) out.push([y, by.get(String(y)) ?? 0])
  return out
}

/**
 * Each year's share of the stem's radius: one growth ring per year, its
 * **width** proportional to that year's hours.
 *
 * Width, not area. The outer rings enclose far more wood simply because the
 * circumference is larger, and that is how a real stem works - so the ratio
 * the slide's headline states is the ratio of two widths, read straight off
 * the picture. Nothing is given a minimum: a lean year really does lay down a
 * narrow ring, and propping it up would be the picture lying about the number
 * printed beside it.
 */
export function ringWidths(hours: readonly number[]): number[] {
  let total = 0
  for (const x of hours) total += Math.max(0, x)
  if (total <= 0) return hours.map(() => (hours.length === 0 ? 0 : 1 / hours.length))
  return hours.map((x) => Math.max(0, x) / total)
}

export interface SlideRow {
  label: string
  value: string
  /** 0-1, for the bar drawn behind the row. */
  share: number
}

/** One bar of a bar chart. `peak` is the one the slide is about. */
export interface ChartBar {
  label: string
  value: number
  peak?: boolean
}

/** One row of a heatmap: a name, a figure, and a cell per column. */
export interface ChartRow {
  label: string
  value: string
  cells: number[]
}

/*
 * One shape per chart, rather than a field per slide.
 *
 * Six bespoke series on `Slide` would be six things the renderer has to know
 * about by name; three kinds it can draw means a slide only has to say which
 * picture it wants. Adding the next chart is then a series, not a component.
 */
export type SlideChart =
  | { kind: 'bars'; bars: ChartBar[] }
  /** A year of days, 7 x 53. `mark` is one day; `run` is an inclusive stretch. */
  | {
      kind: 'calendar'
      from: string
      to: string
      days: Array<[string, number]>
      mark?: string
      run?: [string, string]
    }
  | { kind: 'grid'; rows: ChartRow[]; columns: string[] }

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
  /**
   * The picture behind the figure.
   *
   * Only where it says something the headline does not: the biggest month
   * against the other eleven, the biggest week against the year, a day inside
   * its calendar. A slide whose chart would be one bar, or would restate the
   * number beside it, has none - the user cuts anything they already know.
   */
  chart?: SlideChart
  /**
   * The output slide's unit, collapsed by `unitKey`, which picks the scene
   * behind it: `scenes/output-word.ts` before `scenes/output.ts`. Only the
   * output slide carries one.
   */
  unitKey?: string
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

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
]

/*
 * Mark the largest bar, which is the one every one of these slides is about.
 *
 * First wins on a tie, and a zero is never marked: an empty year would
 * otherwise point at January for no reason.
 */
function markPeak(bars: ChartBar[]): ChartBar[] {
  let best = 0
  let at = -1
  bars.forEach((b, i) => {
    if (b.value > best) {
      best = b.value
      at = i
    }
  })
  return bars.map((b, i) => (i === at ? { ...b, peak: true } : b))
}

/** Twelve months, zeros included - a month with no work is a real zero. */
function monthBars(rows: readonly SessionRow[], year: number): ChartBar[] {
  const by = sumBy(rows, (r) => r.date.slice(0, 7))
  return markPeak(
    MONTH_SHORT.map((label, i) => ({
      label,
      value: by.get(`${year}-${String(i + 1).padStart(2, '0')}`) ?? 0
    }))
  )
}

/**
 * Every week the year touches, from the Monday of 1 January to the Monday of
 * 31 December - about 53 bars, zeros included, so a quiet stretch reads as a
 * gap rather than being closed up.
 */
function weekBars(rows: readonly SessionRow[], year: number): ChartBar[] {
  const by = sumBy(rows, (r) => weekOf(r.date))
  const bars: ChartBar[] = []
  const last = dayNumber(weekOf(`${year}-12-31`))
  for (let d = dayNumber(weekOf(`${year}-01-01`)); d <= last; d += 7) {
    const key = dateOf(d)
    bars.push({ label: dayLabel(key), value: by.get(key) ?? 0 })
  }
  return markPeak(bars)
}

/** Seven days, Monday first - the week `weekOf` starts on. */
function weekdayBars(rows: readonly SessionRow[]): ChartBar[] {
  const by = sumBy(rows, (r) => WEEKDAYS[weekdayOf(r.date)])
  return markPeak(
    [1, 2, 3, 4, 5, 6, 0].map((i) => ({
      label: WEEKDAYS[i].slice(0, 3),
      value: by.get(WEEKDAYS[i]) ?? 0
    }))
  )
}

/**
 * Twenty-four hours, with **both** hours of the peak window marked - the slide
 * names a two-hour window, so marking one bar would point at half of it.
 * Every sixth hour is labelled; twenty-four labels do not fit.
 */
function hourBars(timed: readonly SessionRow[], peakStart: number): ChartBar[] {
  const per = new Array<number>(24).fill(0)
  for (const r of timed) per[r.hour as number] += r.runningS / 3600
  return per.map((value, hour) => ({
    label: hour % 6 === 0 ? `${hour % 12 === 0 ? 12 : hour % 12}${hour < 12 ? 'a' : 'p'}` : '',
    value,
    peak: hour === peakStart || hour === (peakStart + 1) % 24
  }))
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
    /*
     * One row per new project, a column per month, shaded by hours - *"i kinda
     * wanna see what the projects are and their time breakdown, as well as a
     * heatmap of when i worked on them"*.
     *
     * The name and the total live **on the heatmap row** rather than in a
     * second list above it. Two stacked lists of the same ten projects is
     * twice the height and the same information, and a name beside its own
     * band of colour is how a heatmap is read anywhere else.
     *
     * Eight at most: past that the rows are thinner than the type beside them.
     */
    const mine = projects.filter(([p]) => fresh.has(p)).slice(0, 8)
    slides.push({
      id: 'newprojects',
      headline: `${fresh.size}`,
      caption: `new ${word(fresh.size, 'project')} this year`,
      detail:
        biggest === undefined
          ? [...fresh].join(', ')
          : `the biggest was ${biggest[0]} at ${h(biggest[1])} h`,
      chart: {
        kind: 'grid',
        columns: MONTH_SHORT,
        rows: mine.map(([name, hrs]) => {
          const theirs = rows.filter((r) => r.project === name)
          return {
            label: name,
            value: `${h(hrs)} h`,
            cells: MONTH_SHORT.map((_, i) =>
              hoursOf(
                theirs.filter(
                  (r) => r.date.slice(0, 7) === `${year}-${String(i + 1).padStart(2, '0')}`
                )
              )
            )
          }
        })
      }
    })
  }

  /*
   * Every tracked year, as a trunk in cross-section with one growth ring each.
   *
   * It reads `all`, not `rows`: the claim is about the whole history, which is
   * what makes it a different statement from `vslast` (this year against last)
   * rather than a second reading of the same one.
   */
  const yearly = yearlyHours(all, year)
  if (yearly.length > 1) {
    const firstYear = yearly[0][1]
    const thisYear = yearly[yearly.length - 1][1]
    if (moved(thisYear, firstYear)) {
      slides.push({
        id: 'years',
        headline: `${num1(thisYear / firstYear)}x`,
        caption: 'the work you did in your first year',
        // The unit is said once: "229 h in 2023, 546 in 2024, 1,070 this year".
        detail: yearly
          .map(
            ([y, hrs], i) =>
              `${h(hrs)}${i === 0 ? ' h' : ''} ${y === year ? 'this year' : `in ${y}`}`
          )
          .join(', ')
      })
    }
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
      detail: `${h(months[0][1])} h, against ${h(hours / months.length)} h in an average month this year`,
      chart: { kind: 'bars', bars: monthBars(rows, year) }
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
      detail: `the week of ${dayLabel(monday)}, against ${h(hours / weeks.length)} h in an average week you worked`,
      chart: { kind: 'bars', bars: weekBars(rows, year) }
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
      detail: `${plural(count, 'session')}, your longest day of the year`,
      chart: {
        kind: 'calendar',
        from: `${year}-01-01`,
        to: `${year}-12-31`,
        days: [...days],
        mark: date
      }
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
      detail: `${dayLabel(run.from)} to ${dayLabel(run.to)}, your longest streak of ${year}`,
      // The same calendar as the biggest day, which is the point: the run is
      // read against the year, and the two slides share one picture.
      chart: {
        kind: 'calendar',
        from: `${year}-01-01`,
        to: `${year}-12-31`,
        days: [...days],
        run: [run.from, run.to]
      }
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
        detail: `${h(best)} h against ${h(mean)} h on an average day of the week, ${FLEXIBLE_ONLY}`,
        chart: { kind: 'bars', bars: weekdayBars(flexible) }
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
        detail: `${Math.round((peak / timedHours) * 100)}% of the ${h(timedHours)} h this app timed, over ${plural(timed.length, 'session')}`,
        chart: { kind: 'bars', bars: hourBars(timed, peakStart) }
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
    /*
     * **The headline unit is the one with the most hours, not the biggest
     * count.** By count, words win every year - a word is a small unit and an
     * essay has thousands of them - so a scene built for questions, slides or
     * components would never be the one on screen. Hours are what the unit cost
     * to produce, which is also the measure the five rows below are already
     * drawn in, so the slide now agrees with its own chart. The figure is still
     * that unit's quantity: the sentence is "97,679 words written".
     */
    const unit = byHours[0]?.[0] ?? units[0][0]
    const qty = qtyOf.get(unit) ?? 0
    const tasks = folded.filter((r) => r.unit === unit).map((r) => r.task ?? '')
    const verb = verbFor(unit, tasks)
    const sessions = folded.filter((r) => r.unit === unit).length.toLocaleString()
    slides.push({
      id: 'output',
      /* The unit, collapsed the way the constellation collapses it, so a
         scene file is `output-word` whether the year said word or Words. */
      unitKey: unitKey(unit),
      headline: Number(qty.toFixed(2)).toLocaleString(),
      caption: `${word(qty, unit)}${verb === '' ? '' : ` ${verb}`}`,
      /* No mention of bars: the slide has a scene, and a scene stands its
         slide's rows down - the sentence described a chart nobody can see. */
      detail: `across ${sessions} sessions`,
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
      detail: `${h(courses[0][1])} h${courses.length > 1 ? `, ahead of ${courses[1][0]} at ${h(courses[1][1])} h` : ''}`,
      chart:
        courses.length > 1
          ? {
              kind: 'bars',
              bars: markPeak(
                courses.slice(0, 6).map(([name, hrs]) => ({ label: name, value: hrs }))
              )
            }
          : undefined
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
      detail: `${lengths[0][1].toLocaleString()} of ${planned.length.toLocaleString()} runs, and a typical run went ${num1(medianOf(planned.map((r) => r.runningS / 60)))} min`,
      /*
       * How often each length was set, shortest first - the figure says which
       * length won, the chart says whether it won by a mile or a nose. Counts,
       * not hours: the slide is about reaching for a timer, not about time.
       * The eight most-used, back in order of length so the axis means
       * something.
       */
      chart: {
        kind: 'bars',
        bars: markPeak(
          lengths
            .slice(0, 8)
            .sort((a, b) => Number(a[0]) - Number(b[0]))
            .map(([min, count]) => ({ label: min, value: count }))
        )
      }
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
