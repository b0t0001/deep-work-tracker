/**
 * Photographs the fireworks slide's intro, which the shoot harness cannot.
 *
 * The shoot harness drives the real dashboard, and the page draws nothing
 * while it waits for the tab to arrive - so a scene's clock reads about 16 s on
 * the first frame that is actually drawn and every `--times` capture is of the
 * settled hold. The opening drone shot is over by then. This runs the scene on
 * its own instead and asks it for a named moment, so a frame 120 ms in is drawn
 * as 120 ms in.
 *
 *   npx esbuild scripts/wrapped-first-intro-page.ts --bundle --format=iife \
 *     --outfile=out/intro/page.js --log-level=warning
 *   npx esbuild scripts/wrapped-first-intro.ts --bundle --platform=node \
 *     --format=cjs --target=node22 --external:electron --outfile=out/intro/index.js \
 *     --log-level=warning
 *   npx electron out/intro/index.js --out notes/wrapped-frames/build/fire \
 *     --times 0,120,250,380,500,620,900,1500,2200,3000 --size 1600x900
 *
 * `--still` captures `still()` instead. Pixels come back through
 * `toDataURL` on the canvas, not `capturePage`, so no compositor or occlusion
 * behaviour can get between the draw and the file.
 */
import { app, BrowserWindow } from 'electron'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : fallback
}

const outDir = arg('out', 'notes/wrapped-frames/build/fire')
const times = arg('times', '0,120,250,380,500,620,900,1500,2200,3000')
  .split(',')
  .map(Number)
  .filter((t) => Number.isFinite(t))
const [width, height] = arg('size', '1600x900').split('x').map(Number)

app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')

app.whenReady().then(async () => {
  mkdirSync(outDir, { recursive: true })
  const window = new BrowserWindow({
    show: true,
    x: -6000,
    y: -3000,
    skipTaskbar: true,
    focusable: false,
    frame: false,
    useContentSize: true,
    width,
    height,
    webPreferences: { backgroundThrottling: false, offscreen: false }
  })
  window.webContents.on('console-message', (event) => {
    const e = event as unknown as { level?: string; message: string }
    if (e.level === 'error' || e.level === 'warning') console.log(`    [${e.level}] ${e.message}`)
  })

  // A real file beside the bundle: a `data:` URL is an opaque origin and may
  // not load a `file://` script, so the page would come up blank.
  const html = join(__dirname, 'page.html')
  writeFileSync(
    html,
    '<!doctype html><meta charset="utf-8">' +
      '<style>html,body{margin:0;background:#000}canvas{display:block}</style>' +
      // `defer`, or the script runs while the head is still parsing and
      // `document.body` is null.
      '<body><script defer src="./page.js"></script>\n'
  )
  await window.loadFile(html, { query: { w: String(width), h: String(height) } })

  const save = async (name: string, js: string): Promise<void> => {
    const url = (await window.webContents.executeJavaScript(js, true)) as string
    const file = join(outDir, `${name}.png`)
    writeFileSync(file, Buffer.from(url.slice('data:image/png;base64,'.length), 'base64'))
    console.log(`  ${file}`)
  }

  if (process.argv.includes('--still')) await save('01-first-still', 'window.still()')
  else for (const t of times) await save(`01-first-t${t}`, `window.shot(${t})`)

  window.destroy()
  app.quit()
})
