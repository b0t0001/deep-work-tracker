/**
 * The pictures behind the figures.
 *
 * *"add charts to help visualize the data"*. Three kinds, drawn by hand rather
 * than with Recharts: every one of them is a few rects on a uniform grid, which
 * is less code as svg than as a chart library's axes, and none of them wants a
 * tooltip, a cursor or a legend. Recharts stays where the Analytics tab needs
 * its axis measurement.
 *
 * **Bars are an svg of rects plus an HTML label row.** The rects stretch, so
 * the svg takes `preserveAspectRatio="none"` and fills whatever width it is
 * given; type in that svg would stretch with it, so the labels are a CSS grid
 * of the same column count underneath, which also keeps them in the page's own
 * font rather than an svg copy of it.
 *
 * **The calendar keeps its aspect**, because a day has to stay square, so its
 * month names are svg text - uniformly scaled and therefore safe.
 *
 * **Colour**: the peak takes the slide's headline hue, everything else a white
 * tint. On the near-black plate that is an accent on near-black, never an
 * accent on an accent tint.
 */
import { dayShade } from '@shared/dayShade'
import { dateOf, dayNumber, weekdayOf } from '@shared/insightKit'
import type { ChartBar, SlideChart } from '@shared/wrapped'

/** Label every bar while they fit, then roughly eight, and always the peak. */
function labelled(bars: readonly ChartBar[], i: number): boolean {
  if (bars[i].label === '') return false
  if (bars[i].peak) return true
  const every = bars.length <= 14 ? 1 : Math.ceil(bars.length / 8)
  return i % every === 0
}

function Bars({ bars, lead }: { bars: ChartBar[]; lead: string }): React.JSX.Element {
  const max = Math.max(...bars.map((b) => b.value))
  const gap = bars.length > 20 ? 0.26 : 0.34
  const peak = bars.findIndex((b) => b.peak === true)
  return (
    <div className="wch wch--bars" style={{ '--wch-cols': bars.length } as React.CSSProperties}>
      <svg
        className="wch__plot"
        viewBox={`0 0 ${bars.length} 100`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${bars.length} bars, the largest ${max.toFixed(1)}`}
      >
        {bars.map((bar, i) => {
          // A floor of 1.5, so a week with a little work is still a mark
          // rather than nothing. A true zero stays empty.
          const height = max > 0 && bar.value > 0 ? Math.max(1.5, (bar.value / max) * 100) : 0
          return (
            <rect
              key={`${bar.label}-${i}`}
              className={`wch__bar${bar.peak ? ' is-peak' : ''}`}
              x={i + gap / 2}
              y={100 - height}
              width={1 - gap}
              height={height}
              fill={bar.peak ? lead : 'rgba(242,244,247,0.22)'}
              /* Two delays for two animations: the rise is staggered left to
                 right, the dim (or, on the peak, the brightening) happens on
                 every bar at once, at the moment the marker arrives. A single
                 value would stagger both and the marker would land on a bar
                 that lights up some way after it. */
              style={{ animationDelay: `${Math.round((i / bars.length) * 420)}ms, 980ms` }}
            />
          )
        })}
        {/*
         * The marker, drawn last so it is over the bars.
         *
         * *"A marker then slides from January and lands on the biggest week"*.
         * It travels in user units - `translateX(n px)` on an SVG child is n
         * units, and the viewBox is one unit per bar - so it lands on the
         * peak's own column whatever the bar count or the window width. The
         * stroke is `non-scaling-stroke`, because `preserveAspectRatio="none"`
         * stretches the plot horizontally and a plain 0.1-unit rule would be a
         * hairline at 53 bars and a slab at 12.
         */}
        {peak >= 0 && (
          <line
            className="wch__sweep"
            x1={0.5}
            x2={0.5}
            y1={0}
            y2={100}
            stroke={lead}
            strokeWidth={3}
            vectorEffect="non-scaling-stroke"
            style={{ '--wch-travel': peak } as React.CSSProperties}
          />
        )}
      </svg>
      <div className="wch__ticks">
        {bars.map((bar, i) => (
          <span
            key={`${bar.label}-${i}`}
            className={bar.peak ? 'is-peak' : undefined}
            style={bar.peak ? { color: lead } : undefined}
          >
            {labelled(bars, i) ? bar.label : ''}
          </span>
        ))}
      </div>
    </div>
  )
}

/**
 * A year as 7 x 53 squares, the same shape as the Analytics calendar so the
 * two read as one picture of the same thing.
 *
 * **Shade is `dayShade`'s fixed 4 h target, in white rather than the accent.**
 * Relative to the busiest day of the year it is unreadable: against a 15 h
 * record an ordinary 3 h day sits at a fifth of full and the year renders as a
 * grey smudge. It is also the grading the user rejected for the Analytics
 * calendar - *"I shouldn't be grading myself based off the maximum"* - and the
 * slide's own comparison is carried by the marked cell and the headline, not
 * by the other 364 squares. White, because the accent is spoken for: the mark
 * and the run are drawn in it.
 */
function Calendar({
  chart,
  lead
}: {
  chart: Extract<SlideChart, { kind: 'calendar' }>
  lead: string
}): React.JSX.Element {
  const hours = new Map(chart.days)
  const first = dayNumber(chart.from) - ((weekdayOf(chart.from) + 6) % 7)
  const last = dayNumber(chart.to)
  const weeks = Math.ceil((last - first + 1) / 7)
  const cell = 3
  const pad = 0.45
  const runFrom = chart.run === undefined ? null : dayNumber(chart.run[0])
  const runTo = chart.run === undefined ? null : dayNumber(chart.run[1])
  const squares: React.JSX.Element[] = []
  for (let w = 0; w < weeks; w += 1) {
    for (let d = 0; d < 7; d += 1) {
      const n = first + w * 7 + d
      if (n < dayNumber(chart.from) || n > last) continue
      const date = dateOf(n)
      const value = hours.get(date) ?? 0
      const inRun = runFrom !== null && n >= runFrom && n <= runTo!
      const marked = chart.mark === date
      squares.push(
        <rect
          key={date}
          x={w * cell + pad}
          y={d * cell + pad}
          width={cell - pad * 2}
          height={cell - pad * 2}
          rx={0.55}
          fill={
            inRun || marked
              ? lead
              : value > 0
                ? `rgba(242,244,247,${((dayShade(value).accentPercent / 100) * 0.9).toFixed(3)})`
                : 'rgba(242,244,247,0.06)'
          }
          stroke={marked ? '#f2f4f7' : undefined}
          strokeWidth={marked ? 0.5 : undefined}
        />
      )
    }
  }
  // A month name under the week its first day falls in.
  const months: React.JSX.Element[] = []
  for (let m = 0; m < 12; m += 1) {
    const start = `${chart.from.slice(0, 4)}-${String(m + 1).padStart(2, '0')}-01`
    const w = Math.floor((dayNumber(start) - first) / 7)
    months.push(
      <text key={m} x={w * cell} y={7 * cell + 2.6} className="wch__month">
        {['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'][m]}
      </text>
    )
  }
  return (
    <svg
      className="wch wch--calendar"
      viewBox={`0 0 ${weeks * cell} ${7 * cell + 4}`}
      role="img"
      aria-label={`The year as a calendar, ${chart.days.length} days worked`}
    >
      {squares}
      {months}
    </svg>
  )
}

/** A row per project, a column per month, shaded by hours. */
function Grid({
  chart,
  lead
}: {
  chart: Extract<SlideChart, { kind: 'grid' }>
  lead: string
}): React.JSX.Element {
  const max = Math.max(...chart.rows.flatMap((r) => r.cells), 1)
  return (
    <div
      className="wch wch--grid"
      style={{ '--wch-cols': chart.columns.length } as React.CSSProperties}
    >
      {chart.rows.map((row, i) => (
        <div className="wch__row" key={row.label} style={{ animationDelay: `${260 + i * 60}ms` }}>
          <span className="wch__name">{row.label}</span>
          <span className="wch__cells">
            {row.cells.map((value, c) => (
              <i
                key={chart.columns[c]}
                style={{
                  background: value > 0 ? lead : 'rgba(242,244,247,0.07)',
                  opacity: value > 0 ? 0.3 + 0.7 * (value / max) : 1
                }}
              />
            ))}
          </span>
          <span className="wch__value">{row.value}</span>
        </div>
      ))}
      <div className="wch__row wch__row--axis">
        <span className="wch__name" />
        <span className="wch__cells">
          {chart.columns.map((c) => (
            <i key={c} className="wch__col">
              {c.slice(0, 1)}
            </i>
          ))}
        </span>
        <span className="wch__value" />
      </div>
    </div>
  )
}

export function SlideChartView({
  chart,
  lead
}: {
  chart: SlideChart
  lead: string
}): React.JSX.Element | null {
  if (chart.kind === 'bars') return <Bars bars={chart.bars} lead={lead} />
  if (chart.kind === 'calendar') return <Calendar chart={chart} lead={lead} />
  return <Grid chart={chart} lead={lead} />
}
