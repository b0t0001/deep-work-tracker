/**
 * The course scene's stacks: hours per course, largest first, the six the
 * `course` slide's chart draws. The first is the headline's course.
 */
import { courseFrom } from '../courses'
import { ranked, sumBy } from '../insightKit'
import type { SessionRow } from '../analytics'

export interface CourseStack {
  name: string
  hours: number
}

export function courseStacks(rows: readonly SessionRow[], most = 6): CourseStack[] {
  return ranked(sumBy(rows, (r) => courseFrom(r.task)))
    .slice(0, most)
    .map(([name, hours]) => ({ name, hours }))
}
