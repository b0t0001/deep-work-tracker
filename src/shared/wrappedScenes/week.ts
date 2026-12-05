/**
 * The `week` scene's figures: the year as one ridge per week, each ridge that
 * week's own seven days, the biggest week, and which week each month label
 * sits under.
 *
 * Pure, so `scripts/wrapped-week-check.ts` can feed it an empty year, a year
 * with one week of work, all zeros, a peak at either end, and a week whose
 * hours all fall on one day.
 */
import type { SessionRow } from '../analytics'
import { dateOf, dayNumber, weekOf } from '../insightKit'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export interface WeekRidge {
  /** Hours worked, Monday through Sunday. */
  days: number[]
  hours: number
  /** The week's Monday, `MM/DD`. */
  label: string
  /** 0-11: the month the week's Thursday falls in, so a split week has one. */
  month: number
}

export interface Waterfall {
  /** Every week the year touches, zeros included - a dead week is a flat line. */
  weeks: WeekRidge[]
  /** The biggest week, or -1 when nothing was worked. */
  peak: number
  /** The biggest week's own label (`01/12`), or '' with no peak. */
  peakLabel: string
  /** The biggest week's hours: what the ridge heights are scaled against. */
  topHours: number
  /** Each month present, and the week its label sits under. */
  months: { name: string; from: number }[]
}

/**
 * The weeks from the Monday of 1 January to the Monday of 31 December, the
 * same span the slide's own bars cover, so the peak here is the peak the
 * slide's text names.
 */
export function weekRidges(rows: readonly SessionRow[], year: number): Waterfall {
  const byDay = new Map<string, number>()
  for (const r of rows) {
    if (typeof r.date !== 'string' || r.date.length < 10) continue
    byDay.set(r.date, (byDay.get(r.date) ?? 0) + Math.max(0, r.runningS) / 3600)
  }
  const weeks: WeekRidge[] = []
  const last = dayNumber(weekOf(`${year}-12-31`))
  for (let d = dayNumber(weekOf(`${year}-01-01`)); d <= last; d += 7) {
    const days: number[] = []
    for (let i = 0; i < 7; i++) days.push(byDay.get(dateOf(d + i)) ?? 0)
    const monday = dateOf(d)
    weeks.push({
      days,
      hours: days.reduce((a, b) => a + b, 0),
      label: `${monday.slice(5, 7)}/${monday.slice(8, 10)}`,
      month: Number(dateOf(d + 3).slice(5, 7)) - 1
    })
  }
  let peak = -1
  weeks.forEach((w, i) => {
    if (w.hours > 0 && (peak < 0 || w.hours > weeks[peak].hours)) peak = i
  })
  const months: { name: string; from: number }[] = []
  for (const [i, w] of weeks.entries()) {
    const name = MONTHS[w.month]
    if (name !== undefined && months[months.length - 1]?.name !== name)
      months.push({ name, from: i })
  }
  return {
    weeks,
    peak,
    peakLabel: peak >= 0 ? weeks[peak].label : '',
    topHours: peak >= 0 ? weeks[peak].hours : 0,
    months
  }
}

/**
 * How tall a week's ridge stands, 0-1 against the biggest week.
 *
 * It is the week's **total** hours, not its biggest day: the slide's headline
 * is the biggest week, so the biggest week has to be the tallest ridge. The
 * shape within it comes from `ridgeCurve`. `gamma` above 1 exaggerates, which
 * is the point - a quiet week should read as nearly a line beside the biggest
 * one, not as a slightly shorter hill.
 */
export function ridgeHeight(hours: number, topHours: number, gamma: number): number {
  if (!(topHours > 0) || !(hours > 0)) return 0
  return Math.pow(Math.min(1, hours / topHours), gamma)
}

/**
 * A week's seven days as one curve, zero at both ends so the ridge closes on
 * its own baseline, Catmull-Rom'd so two days of work read as two peaks rather
 * than a sawtooth. `samples + 1` heights, 0-1 against the week's own biggest
 * day: this is the ridge's shape, and `ridgeHeight` is its size.
 */
export function ridgeCurve(days: readonly number[], samples: number): number[] {
  const top = Math.max(0, ...days)
  const p = [0, ...days.map((h) => (top > 0 ? Math.max(0, h) / top : 0)), 0]
  const at = (i: number): number => p[Math.min(p.length - 1, Math.max(0, i))]
  const spans = p.length - 1
  const out: number[] = []
  for (let s = 0; s <= Math.max(1, samples); s++) {
    const u = (s / Math.max(1, samples)) * spans
    const i = Math.min(spans - 1, Math.floor(u))
    const f = u - i
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    const v =
      0.5 *
      (2 * p1 +
        (p2 - p0) * f +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f +
        (3 * p1 - p0 - 3 * p2 + p3) * f * f * f)
    out.push(Math.max(0, v))
  }
  return out
}

/**
 * Where the peak's label goes beside its crest: to the right unless that would
 * run past `limit`, then to the left. Returns the label's left edge.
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

/** The frame and the stack's layout, in CSS px: what the flyby moves over. */
export interface FlyLay {
  width: number
  height: number
  /** Week 0's zero line, and how far each week steps up and across. */
  base: number
  dy: number
  x0: number
  dx: number
  ridgeW: number
}

/**
 * The flyby camera at progress `p`: a magnification about a centre that climbs
 * the stack with the reveal and lands on the middle of the frame.
 *
 * One eased parameter drives the scale and the centre both, and that easing's
 * derivative is zero at `p = 1`, so every component's rate of change is too -
 * the move hands over to the resting view with no kink. The scale never drops
 * below 1, or the magnification would sample outside the picture.
 */
export function flyby(
  p: number,
  weeks: number,
  zoom: number,
  lay: FlyLay
): { scale: number; cx: number; cy: number } {
  const q = Math.min(1, Math.max(0, p))
  /* Smoothstep, not an ease-out: an ease-out spends most of the move in the
     first half second and the rest of the flyby is already the wide view.
     This holds the camera in among the traces and settles at the end, and its
     derivative is zero at both ends, which is what keeps the hand-over to the
     resting view free of a kink. */
  const ease = q * q * (3 - 2 * q)
  /* The row under the camera climbs on a smoothstep, not on the reveal's own
     linear head: clamping a linear head at either end of the stack leaves a
     corner, and a corner in the camera's speed is the jolt the user calls
     jerky. The reveal runs a few rows ahead of the camera as a result, which
     is the right way round - a trace is already there as you reach it. */
  const head = Math.max(0, weeks - 1) * ease
  const rowY = lay.base - head * lay.dy
  const rowX = lay.x0 + head * lay.dx + lay.ridgeW * 0.5
  return {
    scale: 1 + (zoom - 1) * (1 - ease),
    cx: rowX + (lay.width * 0.5 - rowX) * ease,
    cy: rowY + (lay.height * 0.5 - rowY) * ease
  }
}
