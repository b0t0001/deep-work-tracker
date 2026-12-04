/**
 * The `week` scene's figures: the weekly bars as a waveform's envelope, the
 * peak the playhead parks on, and which weeks each month label sits under.
 *
 * Pure, so `scripts/wrapped-week-check.ts` can feed it an empty year, one
 * week, all zeros and a peak at either end.
 */
import type { ChartBar } from '../wrapped'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export interface WeekMonth {
  name: string
  /** First and last bar index of the weeks this month holds. */
  from: number
  to: number
}

export interface WeekLayout {
  /** 0-1 per bar, the bar's hours against the biggest; zeros stay zero. */
  envelope: number[]
  /** The marked bar, or -1 when nothing is (an empty or all-zero year). */
  peak: number
  /** The peak bar's own label (`01/12`), or '' with no peak. */
  peakLabel: string
  months: WeekMonth[]
}

/**
 * A week belongs to the month its Thursday falls in, so the week of Monday
 * 12/29 that holds 1 January is January's. Labels are `MM/DD` with no year: a
 * December label on the first bar is the year before.
 */
function monthOf(label: string, index: number, year: number): number {
  const [m, d] = label.split('/').map(Number)
  if (!Number.isFinite(m) || !Number.isFinite(d)) return -1
  const y = index === 0 && m === 12 ? year - 1 : year
  return new Date(Date.UTC(y, m - 1, d + 3)).getUTCMonth()
}

export function weekLayout(bars: readonly ChartBar[], year: number): WeekLayout {
  const top = Math.max(0, ...bars.map((b) => b.value))
  const envelope = bars.map((b) => (top > 0 ? Math.max(0, b.value) / top : 0))
  const peak = bars.findIndex((b) => b.peak === true && b.value > 0)
  const months: WeekMonth[] = []
  bars.forEach((b, i) => {
    const m = monthOf(b.label, i, year)
    if (m < 0) return
    const last = months[months.length - 1]
    if (last !== undefined && last.name === MONTHS[m]) last.to = i
    else months.push({ name: MONTHS[m], from: i, to: i })
  })
  return { envelope, peak, peakLabel: peak >= 0 ? bars[peak].label : '', months }
}

/**
 * Where the peak's label goes beside its playhead: to the right unless that
 * would run past `limit`, then to the left. Returns the label's left edge.
 */
export function labelLeft(x: number, labelWidth: number, gap: number, limit: number): number {
  return x + gap + labelWidth <= limit ? x + gap : x - gap - labelWidth
}

/** A text line's rectangle in CSS px, with a margin to its right. */
export interface TextRect {
  l: number
  t: number
  r: number
  b: number
}

/**
 * Where the slide's text lines actually are, as main.css sets them - the same
 * reading as the projects scene: `.wrapped__advance` pads
 * clamp(28px, 6vw, 120px) and centres the block between the bars and the
 * footer; headline, caption and detail take their clamp() sizes and line
 * heights. Letter-spacing is negative and left out, so a measure errs wide.
 * Each rect is the line plus 2.5% W to its right and 1.2% H above and below;
 * null when anything cannot be measured, so the caller falls back to the box.
 */
export function textLines(
  text: { headline: string; caption: string; detail?: string },
  W: number,
  H: number,
  measure: (text: string, font: string) => number
): TextRect[] | null {
  const clamp = (lo: number, v: number, hi: number): number => Math.min(hi, Math.max(lo, v))
  const vw = W / 100
  const pad = clamp(28, 6 * vw, 120)
  const maxW = Math.max(1, Math.min(1100, W - 2 * pad))
  const long = text.headline.length > 12
  const blocks = [
    {
      text: text.headline,
      weight: 900,
      size: long ? clamp(40, 6 * vw, 104) : clamp(56, 10.5 * vw, 184),
      lh: long ? 0.95 : 0.88,
      gap: 0
    },
    { text: text.caption, weight: 600, size: clamp(19, 2.3 * vw, 40), lh: 1.15, gap: 10 },
    { text: text.detail ?? '', weight: 500, size: clamp(13, 1.1 * vw, 18), lh: 1.3, gap: 18 }
  ].filter((x) => x.text !== '')
  const lines: { w: number; h: number; gap: number }[] = []
  for (const blk of blocks) {
    const font = `${blk.weight} ${blk.size}px Archivo, system-ui, sans-serif`
    let line = ''
    let first = true
    const push = (s: string): void => {
      lines.push({ w: measure(s, font), h: blk.size * blk.lh, gap: first ? blk.gap : 0 })
      first = false
    }
    for (const word of blk.text.split(' ')) {
      const next = line === '' ? word : `${line} ${word}`
      if (line !== '' && measure(next, font) > maxW) {
        push(line)
        line = word
      } else line = next
    }
    push(line)
  }
  if (lines.length === 0 || lines.length > MAX_LINES) return null
  if (!lines.every((x) => Number.isFinite(x.w) && Number.isFinite(x.h))) return null
  const total = lines.reduce((s, x) => s + x.h + x.gap, 0)
  // Bars above about 18px, footer below about 65px.
  let y = (18 + H - 65) / 2 - total / 2
  return lines.map((x) => {
    y += x.gap
    const k = {
      l: pad,
      t: y - 0.012 * H,
      r: pad + Math.min(x.w, maxW) + 0.025 * W,
      b: y + x.h + 0.012 * H
    }
    y += x.h
    return k
  })
}

/** The most lines `textLines` reports; the shader holds this many rects. */
export const MAX_LINES = 6
