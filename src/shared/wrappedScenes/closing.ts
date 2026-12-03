/**
 * The pull-out behind the `closing` slide, in powers of ten. The galaxy's
 * radius is hours worked (see `constellation.ts`), so a frame's width is a
 * span of hours and each step can be labelled with the scale it shows, as
 * *Powers of Ten* labels its metres.
 */

/**
 * The spans, in hours, of the labelled steps before the whole year: three
 * powers of ten ending at the largest one under twice the year's hours (the
 * whole galaxy spans about 2.5 times them, so that step always fits inside
 * it). Never below 1 hour: a frame narrower than one session shows nothing.
 */
export function tenSteps(totalHours: number): number[] {
  if (!(totalHours > 0)) return []
  const top = Math.floor(Math.log10(totalHours * 2))
  const out: number[] = []
  for (let k = Math.max(0, top - 2); k <= top; k += 1) out.push(10 ** k)
  return out
}

/** `10³`: the label's exponent, in superscript digits. */
export function powerLabel(hours: number): string {
  const sup = '⁰¹²³⁴⁵⁶⁷⁸⁹'
  return `10${String(Math.round(Math.log10(hours)))
    .split('')
    .map((d) => sup[Number(d)])
    .join('')}`
}
