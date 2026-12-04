/**
 * The words the output slide's rain is made of: the unit's own task names, split
 * and lowercased. Duplicates stay, so a word used in many tasks falls more often.
 * Under `MIN_WORDS` it is topped up from the slide's caption, then from the unit.
 */
import type { UnitTask } from './output'

export const MIN_WORDS = 20
const MAX_LEN = 16

function split(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== '')
    .map((w) => w.slice(0, MAX_LEN))
}

export function rainWords(tasks: readonly UnitTask[], caption: string, unitKey: string): string[] {
  const words = tasks.flatMap((t) => split(t.task))
  const extra = [...split(caption), ...split(unitKey)]
  // shortcut: a year with almost no task names repeats the caption words; fine, it is only rain
  for (let i = 0; words.length < MIN_WORDS && extra.length > 0; i++)
    words.push(extra[i % extra.length])
  return words
}
