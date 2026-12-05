/**
 * npx esbuild scripts/wrapped-output-rain-check.ts --bundle --platform=node --format=esm --outfile=out/checks/rain.mjs && node out/checks/rain.mjs
 */
import { MIN_WORDS, rainWords } from '../src/shared/wrappedScenes/outputRain'

let bad = 0
const ok = (c: boolean, m: string): void => {
  if (!c) bad++
  console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`)
}
const t = (task: string): { task: string; quantity: number } => ({ task, quantity: 1 })

const many = rainWords(
  Array.from({ length: 12 }, (_, i) => t(`Essay Draft ${i}`)),
  'words written',
  'word'
)
ok(many.length === 36, 'keeps duplicates (12 tasks x 3 words)')
ok(many.filter((w) => w === 'essay').length === 12, 'lowercased and repeated')
ok(
  many.every((w) => w === w.toLowerCase() && w !== ''),
  'no empty or mixed-case'
)

const empty = rainWords([], 'words written', 'word')
ok(empty.length >= MIN_WORDS && empty.includes('written'), 'empty input topped up from caption')
const tiny = rainWords([t('Hi there')], '', 'word')
ok(tiny.length >= MIN_WORDS && tiny[0] === 'hi', 'tiny input topped up, task words first')
ok(rainWords([], '', '').length === 0, 'nothing at all gives nothing (scene must cope)')
ok(rainWords([t('a'.repeat(40))], '', '')[0].length === 16, 'long words clipped')
process.exit(bad ? 1 : 0)
