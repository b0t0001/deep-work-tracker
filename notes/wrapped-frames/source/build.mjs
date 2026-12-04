import { pathToFileURL } from 'node:url'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process'; import path from 'node:path'
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const P = { night: '#0b0c10', paper: '#f3efe6', ink: '#16181c', light: '#f2f4f7', pink: '#ff3d8b', orange: '#ff8a1f', yellow: '#ffd23f', cyan: '#2ec5ff', cobalt: '#1f4fd1' }
export const CFG = {
  hours: ['night', 'yellow'], first: ['night', 'pink'], projects: ['paper', 'cobalt'], newprojects: ['night', 'orange'],
  years: ['night', 'cyan'], month: ['paper', 'cobalt'], week: ['night', 'cyan'], bigday: ['night', 'orange'], streak: ['paper', 'cobalt'],
  peak: ['night', 'yellow'], output: ['night', 'cyan'], course: ['paper', 'ink'], timer: ['paper', 'cobalt'],
  equivalent: ['night', 'orange'], closing: ['night', 'pink'] }
const slides = JSON.parse(fs.readFileSync('slides-data.json', 'utf8'))
const only = process.argv[2]
const tpl = fs.readFileSync('template.html', 'utf8')
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
const report = fs.existsSync('contrast.json') ? JSON.parse(fs.readFileSync('contrast.json', 'utf8')) : {}
slides.forEach((s, i) => {
  if (only && !only.split(',').includes(s.id)) return
  const [ground, hl] = CFG[s.id]; const paper = ground === 'paper'
  const n = String(i + 1).padStart(2, '0')
  const html = tpl.replaceAll('__PAPER__', paper ? 'has-paper' : '').replaceAll('__GROUND__', P[ground]).replaceAll('__FG__', paper ? P.ink : P.light)
    .replace('__BARS__', slides.map((_, j) => `<span class="wrapped__bar${j <= i ? ' is-done' : ''}"></span>`).join(''))
    .replace('__LONG__', s.headline.length > 12 ? 'is-long' : '').replace('__HL__', P[hl]).replace('__HEADLINE__', esc(s.headline))
    .replace('__CAPTION__', esc(s.caption)).replace('__DETAIL__', esc(s.detail)).replace('__DIS__', i === 0 ? 'disabled' : '')
    .replace('__N__', i + 1).replace('__NEXT__', i === slides.length - 1 ? 'Finish' : 'Next').replace('__SLIDE__', JSON.stringify(s)).replace('__ART__', s.id)
  const f = path.resolve(`html/${n}-${s.id}.html`); fs.writeFileSync(f, html)
  const url = pathToFileURL(f).href
  const flags = ['--headless=new', '--allow-file-access-from-files', '--hide-scrollbars', '--force-device-scale-factor=1', '--window-size=1600,900', '--virtual-time-budget=8000', '--disable-gpu']
  execFileSync(CHROME, [...flags, `--screenshot=${path.resolve(`out/${n}-${s.id}.png`)}`, url], { stdio: 'ignore' })
  const dom = execFileSync(CHROME, [...flags, '--dump-dom', url], { encoding: 'utf8', maxBuffer: 1e8 })
  const m = dom.match(/<pre id="m">([^<]*)<\/pre>/)?.[1]
  report[s.id] = m ? JSON.parse(m.replace(/&quot;/g, '"')) : 'no measurement'
  console.log(n, s.id, JSON.stringify(report[s.id]))
})
fs.writeFileSync('contrast.json', JSON.stringify(report, null, 1))
