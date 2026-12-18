/**
 * The whole Wrapped story, driven end to end: every slide visited in order,
 * captured, checked for console errors, a scene that loaded and drew, and the
 * contrast of each text line against the pixels actually behind it.
 *
 * A mode of the shoot harness, so it runs the real renderer bundle against a
 * throwaway profile built from a backup - never the real history:
 *
 *   npx electron out/shoot/index.js --story --live --csv <backup.csv> --out <dir> [--size 1900x1000]
 *     [--times 1000,10000] [--trips 20] [--hold 11:60] [--reduced-motion] [--tag name]
 *
 * Per slide: `NN-id-<tag>-t1.jpg` / `-t3.jpg` (one capture under reduced
 * motion), the frame CPU of the stage's draw (median / p95, `--live` only),
 * the time from the press that arrived to the first frame of the new scene,
 * and the minimum contrast of each text line. With `--trips N` it then walks
 * Back to the first slide and forward to the last N times and compares GL
 * objects alive and the JS heap after GC against the values before.
 *
 * `--sheet <story dir> <frames dir> <out.png>` lays each built t3 beside its
 * prototype t3 (or the style frame where there is no prototype).
 *
 * How the page is measured without touching app code: a script injected
 * before the bundle wraps `requestAnimationFrame` (timing only callbacks named
 * `draw`, which is the stage's loop) and counts WebGL buffers, textures and
 * programs created minus deleted - three's own `renderer.info` is not
 * reachable from outside the stage.
 *
 * Contrast is read from a capture taken with the slide's text hidden
 * (`visibility`, so layout and every scene's text-line measurement are
 * unchanged): each pixel in a line's box is the background that line sits
 * on, and the line's colour and opacity are blended over it. `equivalent` is
 * exempt by ruling.
 */
import { writeFileSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, nativeImage } from 'electron'
import type { NativeImage } from 'electron'

const NUMBER: Record<string, string> = {
  hours: '01',
  first: '02',
  projects: '03',
  newprojects: '04',
  years: '05',
  month: '05',
  week: '06',
  bigday: '07',
  streak: '08',
  peak: '09',
  output: '10',
  course: '11',
  timer: '12',
  equivalent: '13',
  closing: '14'
}
const CPU_FROM_MS = 1500
const MIN_CONTRAST = 4.5

const INIT = `(() => {
  const S = (window.__story = { draws: [], gl: { buffers: 0, textures: 0, programs: 0, bytes: 0 }, marks: [] });
  const raf = window.requestAnimationFrame.bind(window);
  /*
   * A one-pixel readPixels after the draw, which is what actually drains the
   * pipe - gl.finish() does not sync in Chromium. The CPU figure is taken
   * before it, so it stays the cost of the draw alone; the synced figure is
   * taken after, so the difference is roughly the GPU's share of the frame.
   * getContext on a canvas that already has one returns that context.
   */
  // every main-thread task over 50 ms, [start, duration]
  S.long = [];
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) S.long.push([e.startTime, e.duration]); })
      .observe({ type: 'longtask' });
  } catch (e) {}
  const px = new Uint8Array(4);
  let g = null;
  const drain = (cv) => {
    if (!cv) return null;
    if (!g || g.canvas !== cv) g = cv.getContext('webgl2') || cv.getContext('webgl');
    if (!g || g.isContextLost()) return null;
    g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px);
    return performance.now();
  };
  window.requestAnimationFrame = (cb) =>
    raf((t) => {
      if (cb.name !== 'draw') return cb(t);
      const a = performance.now();
      try { cb(t); } finally {
        const st = document.querySelector('.wrapped__stage');
        const cpu = performance.now() - a;
        const synced = drain(st && st.querySelector('canvas'));
        S.draws.push([a, cpu, !!st && st.classList.contains('has-scene'), synced === null ? null : synced - a]);
        if (S.draws.length > 40000) S.draws.splice(0, 20000);
      }
    });
  const count = (P, make, drop, key) => {
    const m = P[make], d = P[drop];
    P[make] = function (...a) { const r = m.apply(this, a); if (r) S.gl[key] += 1; return r; };
    P[drop] = function (o) { if (o) S.gl[key] -= 1; return d.call(this, o); };
  };
  /*
   * Live bytes of buffers and textures (S.gl.bytes). Renderbuffers and the
   * default framebuffer are not counted, and cube map faces are not counted at
   * all (only a TEXTURE_2D binding is tracked). A texture is its level-0 bytes
   * times 1.34 once mipmapped, so generateMipmap and re-uploads are idempotent.
   */
  const sizes = new WeakMap();
  const bound = {};
  const tex = new WeakMap();
  const setTex = (t, base, mipped) => {
    const r = tex.get(t) || { base: 0, mipped: false };
    r.base = base;
    if (mipped !== undefined) r.mipped = mipped;
    tex.set(t, r);
    setBytes(t, r.base * (r.mipped ? 1.34 : 1));
  };
  const setBytes = (o, n) => { S.gl.bytes += n - (sizes.get(o) || 0); sizes.set(o, n); };
  const bytes = (P) => {
    const wrap = (name, fn) => { const o = P[name]; P[name] = function (...a) { fn(a); return o.apply(this, a); }; };
    wrap('bindBuffer', (a) => { bound['b' + a[0]] = a[1]; });
    wrap('bindTexture', (a) => { bound['t' + a[0]] = a[1]; });
    wrap('bufferData', (a) => {
      const b = bound['b' + a[0]];
      if (b) setBytes(b, typeof a[1] === 'number' ? a[1] : a[1] ? a[1].byteLength : 0);
    });
    wrap('texImage2D', (a) => {
      const t = bound['t' + a[0]];
      if (!t || a[1] !== 0) return;
      const src = a.length >= 9 ? null : a[5];
      const w = src ? src.width || src.videoWidth || 0 : a[3];
      const h = src ? src.height || src.videoHeight || 0 : a[4];
      setTex(t, w * h * 4);
    });
    wrap('texStorage2D', (a) => {
      const t = bound['t' + a[0]];
      if (t) setTex(t, a[3] * a[4] * 4, a[1] > 1);
    });
    wrap('generateMipmap', (a) => {
      const t = bound['t' + a[0]];
      if (t) setTex(t, (tex.get(t) || { base: 0 }).base, true);
    });
    for (const [make, drop] of [['createBuffer', 'deleteBuffer'], ['createTexture', 'deleteTexture']]) {
      const d = P[drop];
      P[drop] = function (o) { if (o) { S.gl.bytes -= sizes.get(o) || 0; sizes.delete(o); tex.delete(o); } return d.call(this, o); };
    }
  };
  for (const P of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
    count(P, 'createBuffer', 'deleteBuffer', 'buffers');
    count(P, 'createTexture', 'deleteTexture', 'textures');
    count(P, 'createProgram', 'deleteProgram', 'programs');
    bytes(P);
  }
})()`

const PAGE = `
  const $ = (s) => document.querySelector(s);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const S = window.__story;
  const count = () => ($('.wrapped__count')?.textContent ?? '').trim();
  // The slide from the story's own list and the counter. A host fiber's props can be the
  // stale alternate mid-update, but the list is the same array in both.
  const slide = () => {
    const el = $('.wrapped');
    if (!el) return null;
    let f = el[Object.keys(el).find((k) => k.startsWith('__reactFiber$'))];
    while (f && !(f.memoizedProps && f.memoizedProps.slides)) f = f.return;
    return f ? f.memoizedProps.slides[Number(count().split('/')[0]) - 1] : null;
  };
  const key = (k) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  const watchStage = () => {
    if (S.watching) return;
    S.watching = true;
    new MutationObserver(() => S.marks.push([performance.now(), $('.wrapped__stage').classList.contains('has-scene')]))
      .observe($('.wrapped__stage'), { attributes: true, attributeFilter: ['class'] });
  };
  // Press until the count moves: a press during an intro only skips it.
  const step = async (k) => {
    const from = count();
    for (let i = 0; i < 60 && count() === from; i += 1) {
      if (i % 8 === 0) { S.press = performance.now(); key(k); }
      await wait(50);
    }
    if (count() === from) throw new Error('step ' + k + ' did not move from ' + from);
    for (let i = 0; i < 60 && !$('.wrapped__stage.has-scene'); i += 1) await wait(50);
  };
`

interface Line {
  sel: string
  box: number
  glyph: number
  /** Percent of the line's glyph area under 4.5. */
  share: number
}
interface SlideResult {
  index: number
  id: string
  headline: string
  errors: string[]
  failures: string[]
  scene: boolean
  draws: number
  cpu: {
    median: number
    p95: number
    frames: number
    syncedMedian: number
    syncedP95: number
  } | null
  hitch: { firstSceneFrameMs: number | null; longestDrawMs: number } | null
  contrast: Line[]
  ground: number[] | null
}

const pct = (xs: number[], p: number): number => {
  if (xs.length === 0) return NaN
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor((s.length - 1) * p))]
}
const round = (x: number, d = 2): number => Math.round(x * 10 ** d) / 10 ** d
const lin = (v: number): number => {
  v /= 255
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}
const lum = (r: number, g: number, b: number): number =>
  0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)

/** How far an rgb triple is from night, #0b0c10, on its worst channel. */
const offNight = (c: number[]): number =>
  Math.max(Math.abs(c[0] - 11), Math.abs(c[1] - 12), Math.abs(c[2] - 16))
const GROUND_TOLERANCE = 3

/**
 * Contrast of a colour (with alpha) over the pixels of a box: the minimum over
 * every pixel (`box`, the brief's literal measure, which includes the empty
 * corners of a line's inline box) and the minimum over the pixels under and
 * within 2 device px of the glyphs (`glyph`), from a mask of the text drawn
 * white on black. The glyph figure is what a reader's eye sits on.
 *
 * `share` is how much of the glyph area is under 4.5, which is what tells a
 * scene apart from a spark. The minimum alone cannot: a background that sweeps
 * through the text's own luminance anywhere behind a letter reads exactly 1.00,
 * whether that is one pixel of a firework or the whole line sitting on light.
 */
function boxContrast(
  bare: NativeImage,
  mask: NativeImage,
  scale: number,
  box: { left: number; top: number; right: number; bottom: number },
  rgba: number[]
): { box: number; glyph: number; share: number } {
  const { width, height } = bare.getSize()
  const px = bare.toBitmap() // BGRA
  const mk = mask.toBitmap()
  const x0 = Math.max(0, Math.floor(box.left * scale))
  const y0 = Math.max(0, Math.floor(box.top * scale))
  const x1 = Math.min(width, Math.ceil(box.right * scale))
  const y1 = Math.min(height, Math.ceil(box.bottom * scale))
  const inked = (x: number, y: number): boolean => {
    for (let dy = -2; dy <= 2; dy += 1)
      for (let dx = -2; dx <= 2; dx += 1) {
        const i = ((y + dy) * width + (x + dx)) * 4
        if (mk[i + 1] > 128) return true
      }
    return false
  }
  const [fr, fg, fb, a] = rgba
  let all = Infinity
  let glyph = Infinity
  let inkPx = 0
  let lowPx = 0
  for (let y = Math.max(2, y0); y < Math.min(height - 2, y1); y += 1) {
    for (let x = Math.max(2, x0); x < Math.min(width - 2, x1); x += 1) {
      const i = (y * width + x) * 4
      const [br, bg, bb] = [px[i + 2], px[i + 1], px[i]]
      const lb = lum(br, bg, bb)
      const lt = lum(fr * a + br * (1 - a), fg * a + bg * (1 - a), fb * a + bb * (1 - a))
      const c = (Math.max(lt, lb) + 0.05) / (Math.min(lt, lb) + 0.05)
      all = Math.min(all, c)
      if (!inked(x, y)) continue
      inkPx += 1
      if (c < MIN_CONTRAST) lowPx += 1
      if (c < glyph) glyph = c
    }
  }
  return {
    box: round(all),
    glyph: round(glyph),
    share: inkPx === 0 ? 0 : round((100 * lowPx) / inkPx, 1)
  }
}

export async function runStory(
  win: BrowserWindow,
  html: string,
  outDir: string,
  opts: {
    size: [number, number]
    times: number[]
    trips: number
    hold: { slide: number; seconds: number } | null
    reduced: boolean
    tag: string
  }
): Promise<boolean> {
  const wc = win.webContents
  const page = <T>(code: string): Promise<T> =>
    wc.executeJavaScript(`(async () => { ${PAGE} ${code} })()`, true) as Promise<T>
  let errors: string[] = []
  wc.on('console-message', (event) => {
    const e = event as unknown as { level?: string; message: string }
    if (e.level === 'error') errors.push(e.message.slice(0, 300))
  })
  // The debugger needs a renderer to talk to: a window that never loaded has none.
  await wc.loadURL('about:blank')
  if (!wc.debugger.isAttached()) wc.debugger.attach('1.3')
  wc.debugger.on('message', (_e, method, params) => {
    if (method === 'Runtime.exceptionThrown')
      errors.push('exception: ' + JSON.stringify(params.exceptionDetails).slice(0, 300))
  })
  await wc.debugger.sendCommand('Runtime.enable')
  await wc.debugger.sendCommand('Page.enable')
  await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: INIT })

  const [w, h] = opts.size
  win.setContentSize(w, h)
  await wc.loadFile(html, { hash: '/dashboard' })
  await new Promise((r) => setTimeout(r, 1000))
  const total = await page<number>(`
    $('.tabs .tab:nth-child(3)').click(); await wait(1500);
    if (!$('.wrapped-card')) throw new Error('no Wrapped card - is it December?');
    S.press = performance.now(); $('.wrapped-card').click();
    for (let i = 0; i < 100 && !$('.wrapped__stage'); i += 1) await wait(50);
    watchStage();
    for (let i = 0; i < 100 && !$('.wrapped__stage.has-scene'); i += 1) await wait(50);
    return Number(count().split('/')[1]);
  `)

  const capture = async (name: string): Promise<NativeImage> => {
    const img = await wc.capturePage()
    writeFileSync(join(outDir, name), img.toJPEG(92))
    return img
  }
  const results: SlideResult[] = []
  const [t1, t3] = opts.times
  for (let index = 0; index < total; index += 1) {
    if (index > 0) await page(`await step('ArrowRight')`)
    const info = await page<{ id: string; headline: string; press: number }>(
      `const s = slide(); return { id: s.id, headline: s.headline, press: S.press }`
    )
    const nn = `${NUMBER[info.id] ?? 'xx'}-${info.id}-${opts.tag}`
    const failures: string[] = []
    const until = (ms: number): Promise<unknown> =>
      page(`await wait(Math.max(0, ${info.press + ms} - performance.now()))`)

    if (opts.reduced) {
      await until(1500)
      await capture(`${nn}.jpg`)
      const shown = await page<string | null>(`return $('.wrapped__headline')?.textContent ?? null`)
      if (shown !== info.headline) failures.push(`not finished: headline "${shown}"`)
    } else {
      await until(t1)
      await capture(`${nn}-t1.jpg`)
      await until(t3)
      await capture(`${nn}-t3.jpg`)
      if (!(await page<boolean>(`return !!$('.wrapped__slide')`)))
        failures.push('text not shown by t3')
    }

    // The scene: a canvas, has-scene, frames drawn, no fallback log.
    const st = await page<{
      scene: boolean
      draws: [number, number, boolean, number | null][]
      marks: [number, boolean][]
      long: [number, number][]
    }>(`
      return { scene: !!$('.wrapped canvas') && !!$('.wrapped__stage.has-scene'),
        draws: S.draws.filter((d) => d[0] >= S.press), marks: S.marks.filter((m) => m[0] >= S.press),
        long: S.long.filter((e) => e[0] >= S.press) };
    `)
    const fallback = errors.filter((e) => e.includes('wrapped: scene'))
    if (!st.scene) failures.push('no scene on the stage')
    if (fallback.length) failures.push('scene fell back')
    if (!opts.reduced && st.draws.length === 0) failures.push('no frame drawn')
    if (errors.length) failures.push(`${errors.length} console error(s)`)

    let cpu: SlideResult['cpu'] = null
    let hitch: SlideResult['hitch'] = null
    if (!opts.reduced) {
      const frames = st.draws.filter(
        (d) => d[0] >= info.press + CPU_FROM_MS && d[0] <= info.press + t3
      )
      const steady = frames.map((d) => d[1])
      const synced = frames.map((d) => d[3]).filter((x): x is number => x !== null)
      cpu = {
        median: round(pct(steady, 0.5)),
        p95: round(pct(steady, 0.95)),
        frames: steady.length,
        syncedMedian: round(pct(synced, 0.5)),
        syncedP95: round(pct(synced, 0.95))
      }
      const on = st.marks.find((m) => m[1])?.[0]
      const first = on === undefined ? undefined : st.draws.find((d) => d[0] >= on && d[2])
      hitch = {
        firstSceneFrameMs: first ? round(first[0] + first[1] - info.press, 0) : null,
        longestDrawMs: round(
          Math.max(0, ...st.draws.filter((d) => d[0] < info.press + 1500).map((d) => d[1])),
          1
        )
      }
    }

    /*
     * The ground: on a night slide the corner least touched by art is read, and
     * must be night (11,12,16). A grey ground once passed every other check
     * here, because none of them measured it - a clear written straight to the
     * default framebuffer skipped the sRGB conversion and put night down as its
     * own linear value, (1,1,1), on every night slide at once.
     *
     * That signature is what is asserted, after the walk: *every* night slide
     * off night is the regression. One slide off night is a scene whose art
     * reaches all five sample points, which is composition rather than a bug -
     * `equivalent` is that case - so it is reported, not failed. The points
     * avoid text and chrome.
     */
    const ground = await page<{ paper: boolean; pts: number[][]; cssWidth: number }>(`
      const W = innerWidth, H = innerHeight;
      return { paper: $('.wrapped').classList.contains('has-paper'), cssWidth: W,
        pts: [[4, 60], [W - 4, 60], [4, H * 0.75], [W - 4, H * 0.75], [W * 0.5, 60]] };
    `)
    let groundRgb: number[] | null = null
    if (!ground.paper) {
      const img = await wc.capturePage()
      const { width } = img.getSize()
      const k = width / ground.cssWidth
      const bmp = img.toBitmap()
      const reads = ground.pts.map(([x, y]) => {
        const i = (Math.round(y * k) * width + Math.round(x * k)) * 4
        return [bmp[i + 2], bmp[i + 1], bmp[i]]
      })
      groundRgb = reads.sort((a, b) => offNight(a) - offNight(b))[0]
    }

    // Contrast, from a capture with the text hidden but still laid out.
    const contrast: Line[] = []
    if (info.id !== 'equivalent') {
      const lines = await page<{ sel: string; box: DOMRect; rgba: number[]; cssWidth: number }[]>(`
        const r = document.createRange();
        const out = [];
        // The footer controls and Close have no fill of their own, so their text is
        // measured against the scene behind it like the slide's lines. A disabled
        // control (Back on the first slide) is exempt, as WCAG exempts inactive UI.
        const chrome = [...document.querySelectorAll('.wrapped__foot > *'), $('.wrapped__close')]
          .filter((el) => el && !el.disabled)
          .map((el) => [el.classList.contains('wrapped__count') ? '.wrapped__count' : el.classList.contains('wrapped__close') ? '.wrapped__close' : el.getAttribute('aria-label') === 'Previous' ? '.wrapped__back' : '.wrapped__next', el]);
        const text = ['.wrapped__headline', '.wrapped__caption', '.wrapped__detail'].map((sel) => [sel, $(sel)]);
        for (const [sel, el] of [...text, ...chrome]) {
          if (!el) continue;
          r.selectNodeContents(el);
          const b = r.getBoundingClientRect();
          const m = getComputedStyle(el).color.match(/[0-9.]+/g).map(Number);
          let a = m[3] ?? 1;
          for (let n = el; n; n = n.parentElement) a *= Number(getComputedStyle(n).opacity);
          out.push({ sel, box: { left: b.left, top: b.top, right: b.right, bottom: b.bottom }, rgba: [m[0], m[1], m[2], a], cssWidth: innerWidth });
        }
        $('.wrapped__slide').style.visibility = 'hidden';
        $('.wrapped__foot').style.visibility = 'hidden';
        $('.wrapped__close').style.visibility = 'hidden';
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return out;
      `)
      const bare = await wc.capturePage()
      await page(`
        $('.wrapped__slide').style.visibility = '';
        $('.wrapped__foot').style.visibility = '';
        $('.wrapped__close').style.visibility = '';
        const m = document.createElement('style'); m.id = 'story-mask';
        m.textContent = '.wrapped__stage{visibility:hidden!important}.wrapped{background:#000!important}.wrapped::before,.wrapped::after{display:none!important}.wrapped__slide,.wrapped__slide *{color:#fff!important;opacity:1!important;text-shadow:none!important;animation:none!important}.wrapped__foot *,.wrapped__close{color:#fff!important;opacity:1!important;border-color:transparent!important}';
        document.head.append(m);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      `)
      const mask = await wc.capturePage()
      await page(`$('#story-mask').remove()`)
      const scale = bare.getSize().width / (lines[0]?.cssWidth ?? w)
      for (const line of lines) {
        // A line nobody can read is a failure, not a pass.
        if (line.rgba[3] === 0) {
          failures.push(`${index} ${line.sel} transparent`)
          continue
        }
        const c = boxContrast(bare, mask, scale, line.box, line.rgba)
        contrast.push({ sel: line.sel.replace('.wrapped__', ''), ...c })
        if (!(c.glyph >= MIN_CONTRAST))
          failures.push(`contrast ${line.sel} ${c.glyph} over ${c.share}% of its glyphs`)
      }
    }

    results.push({
      index,
      id: info.id,
      headline: info.headline,
      errors,
      failures,
      scene: st.scene,
      draws: st.draws.length,
      cpu,
      hitch,
      contrast,
      ground: groundRgb
    })
    errors = []
    const c = contrast.map((l) => `${l.sel} ${l.glyph} (${l.share}% low)`).join(', ')
    console.log(
      `  ${String(index).padStart(2)} ${info.id.padEnd(12)} cpu ${cpu ? `${cpu.median}/${cpu.p95} ms` : '-'}` +
        `  synced ${cpu ? `${cpu.syncedMedian}/${cpu.syncedP95} ms` : '-'}` +
        `  first frame ${hitch?.firstSceneFrameMs ?? '-'} ms (longest ${hitch?.longestDrawMs ?? '-'})` +
        `  longtask ${Math.round(Math.max(0, ...st.long.map((e) => e[1])))} ms` +
        `  ground ${groundRgb?.join(',') ?? 'paper'}  contrast ${c || 'exempt'}  ${failures.length ? 'FAIL ' + failures.join('; ') : 'ok'}`
    )
  }

  /*
   * The clear-colour guard, and it names the fault rather than only noticing
   * one. Night put down as its own *linear* value, (1,1,1), is the sRGB
   * regression and fails whichever slide shows it. A night slide that reads
   * some other colour is a scene whose art reaches all five sample points,
   * which is composition, so it is reported and not failed - and at least one
   * night slide still has to read night, or nothing is clearing it right.
   */
  const night = results.filter((r) => r.ground !== null)
  const asNight = night.filter((r) => offNight(r.ground as number[]) <= GROUND_TOLERANCE)
  const linear = night.filter((r) => {
    const [r8, g8, b8] = r.ground as number[]
    return Math.max(r8, g8, b8) <= 2
  })
  const art = night.filter((r) => !asNight.includes(r) && !linear.includes(r))
  const groundOk = night.length === 0 || (linear.length === 0 && asNight.length > 0)
  const list = (rs: SlideResult[]): string =>
    rs.map((r) => `${r.id} ${(r.ground as number[]).join(',')}`).join(', ')
  console.log(
    `  ground: ${asNight.length}/${night.length} night slides read night within ` +
      `${GROUND_TOLERANCE}` +
      (night.length > 0 && asNight.length === 0
        ? ' - NO night slide reads night, the stage is clearing wrong'
        : '') +
      (linear.length ? `; LINEAR NIGHT (sRGB regression) on ${list(linear)}` : '') +
      (art.length ? `; art to the edges on ${list(art)}` : '')
  )

  const read = async (): Promise<{ heap: number; gl: Record<string, number> }> => {
    await wc.debugger.sendCommand('HeapProfiler.collectGarbage')
    await new Promise((r) => setTimeout(r, 300))
    await wc.debugger.sendCommand('HeapProfiler.collectGarbage')
    const heap = (await wc.debugger.sendCommand('Runtime.getHeapUsage')) as { usedSize: number }
    return { heap: heap.usedSize, gl: await page(`return { ...S.gl }`) }
  }
  /*
   * Every heap reading is taken the same way - settled, then collected -
   * because a reading taken straight off a trip is of a different moment,
   * not of a different amount of memory. One taken without the settle came
   * back at 34 MB between two 18 MB end points and said nothing.
   */
  const settle = (): Promise<unknown> => page(`await wait(1500)`)

  /*
   * `--hold slide:seconds`: sit on one slide and watch memory. Heap is read
   * after 5 s and at the end; live GL bytes the same. Midway the window is
   * resized to 1300x760 and back, because a resize must not reallocate pools
   * or leak. A resize changes render-target sizes, so live bytes legitimately
   * differ after it: the 1% bytes rule is judged between the reading taken
   * once the resize has settled and the end, not against the start. Buffer,
   * texture and program counts must be equal from the settled post-resize
   * reading to the end; start is reported beside them (on `week` the resize
   * itself frees 2 textures and 6.4 MB, so start -> end would fail a good scene).
   * glMBBeforeSlide is the slide before the held one, settled - so a scene's
   * own cost is roughly glMBStart - glMBBeforeSlide (approximate: the previous
   * scene is disposed on the way, and shared pools are not).
   */
  let hold: Record<string, unknown> | null = null
  if (opts.hold) {
    const { slide: hs, seconds } = opts.hold
    await page(
      `for (let i = ${total - 1}; i > ${Math.max(hs - 1, 0)}; i -= 1) { await step('ArrowLeft'); await wait(120); }`
    )
    await settle()
    const beforeSlide = hs > 0 ? await read() : null
    if (hs > 0) await page(`await step('ArrowRight')`)
    const arrived = Date.now()
    const until = (s: number): Promise<unknown> =>
      new Promise((r) => setTimeout(r, Math.max(0, arrived + s * 1000 - Date.now())))
    const mb = (b: number): number => round(b / 2 ** 20, 2)
    await until(5)
    const start = await read()
    const resizeAt = seconds >= 40 ? 30 : seconds / 2
    await until(resizeAt)
    const mid = await read()
    win.setContentSize(1300, 760)
    await new Promise((r) => setTimeout(r, 1500))
    win.setContentSize(w, h)
    await new Promise((r) => setTimeout(r, 1500))
    const resized = await read()
    await until(seconds)
    const end = await read()
    const growth = (end.heap - start.heap) / 2 ** 20
    const bytesDrift = Math.abs(end.gl.bytes - resized.gl.bytes) / Math.max(1, resized.gl.bytes)
    const counts = (r: { gl: Record<string, number> }): Record<string, number> => ({
      buffers: r.gl.buffers,
      textures: r.gl.textures,
      programs: r.gl.programs
    })
    const why: string[] = []
    if (growth > 2) why.push(`heap grew ${round(growth, 2)} MB`)
    if (bytesDrift > 0.01)
      why.push(`GL bytes moved ${round(bytesDrift * 100, 2)}% after the resize`)
    for (const k of ['buffers', 'textures', 'programs'] as const)
      if (resized.gl[k] !== end.gl[k]) why.push(`${k} ${resized.gl[k]} -> ${end.gl[k]}`)
    hold = {
      slide: hs,
      seconds,
      heapMBStart: round(start.heap / 2 ** 20, 2),
      heapMBEnd: round(end.heap / 2 ** 20, 2),
      glBytesStart: start.gl.bytes,
      glBytesBeforeResize: mid.gl.bytes,
      texturesBeforeResize: mid.gl.textures,
      texturesAfterResize: resized.gl.textures,
      glBytesAfterResize: resized.gl.bytes,
      glBytesEnd: end.gl.bytes,
      glMBStart: mb(start.gl.bytes),
      glMBEnd: mb(end.gl.bytes),
      glMBBeforeSlide: beforeSlide ? mb(beforeSlide.gl.bytes) : null,
      counts: { start: counts(start), afterResize: counts(resized), end: counts(end) },
      failures: why,
      ok: why.length === 0
    }
    console.log('  hold', JSON.stringify({ hold }))
    if (why.length) console.log('  HOLD ' + why.join('; '))
    // back to the last slide so a following --trips starts where it expects
    await page(
      `for (let i = ${hs}; i < ${total - 1}; i += 1) { await step('ArrowRight'); await wait(120); }`
    )
  }

  // Leaks: from the last slide, N trips back to the first and forward again.
  let leak: Record<string, number | boolean | string> | null = null
  if (opts.trips > 0) {
    await settle()
    const before = await read()
    const longFrom = await page<number>(`return S.long.length`)
    const heapMB: number[] = []
    for (let trip = 0; trip < opts.trips; trip += 1) {
      if (trip > 0 && trip % 5 === 0) {
        await settle()
        heapMB.push(round((await read()).heap / 2 ** 20, 1))
      }
      await page(`
        for (let i = 1; i < ${total}; i += 1) { await step('ArrowLeft'); await wait(120); }
        for (let i = 1; i < ${total}; i += 1) { await step('ArrowRight'); await wait(120); }
      `)
    }
    await settle()
    const after = await read()
    const within = (a: number, b: number): boolean => Math.abs(b - a) <= Math.max(1, a * 0.05)
    leak = {
      heapMBBefore: round(before.heap / 2 ** 20, 1),
      heapMBAfter: round(after.heap / 2 ** 20, 1),
      heapMBEvery5Trips: heapMB.join(' '),
      buffersBefore: before.gl.buffers,
      buffersAfter: after.gl.buffers,
      texturesBefore: before.gl.textures,
      texturesAfter: after.gl.textures,
      programsBefore: before.gl.programs,
      programsAfter: after.gl.programs,
      ok:
        within(before.heap, after.heap) &&
        within(before.gl.buffers, after.gl.buffers) &&
        within(before.gl.textures, after.gl.textures),
      trailingErrors: errors.length
    }
    console.log('  leak', JSON.stringify(leak))
    const tripLong = await page<number[]>(`return S.long.slice(${longFrom}).map((e) => e[1])`)
    console.log(
      `  longest task during trips (every slide revisited): ${Math.round(Math.max(0, ...tripLong))} ms`
    )
    if (errors.length) console.log('  errors during trips:', errors.slice(0, 5))
  }

  writeFileSync(
    join(outDir, `results-${opts.tag}.json`),
    JSON.stringify(
      { size: opts.size, reduced: opts.reduced, total, results, groundOk, leak, hold },
      null,
      2
    )
  )
  const failed = results.filter((r) => r.failures.length).length
  console.log(
    `\n${total} slides, ${failed} with failures` +
      `${groundOk ? '' : ', GROUND'}${leak && !leak.ok ? ', LEAK' : ''}${hold && !hold.ok ? ', HOLD' : ''}`
  )
  return (
    failed === 0 &&
    groundOk &&
    (leak === null || leak.ok === true) &&
    (hold === null || hold.ok === true)
  )
}

/** Each built t3 beside its prototype t3, or the style frame where there is none. */
export async function buildSheet(storyDir: string, framesDir: string, out: string): Promise<void> {
  const rows: { label: string; built: string; ref: string }[] = []
  for (const [id, nn] of Object.entries(NUMBER)) {
    const built = join(storyDir, `${nn}-${id}-1900-t3.jpg`)
    const proto = join(framesDir, 'proto', `${nn}-${id}-t3.png`)
    const ref = existsSync(proto) ? proto : join(framesDir, `${nn}-${id}.png`)
    if (!existsSync(built) || !existsSync(ref)) continue
    const label = `${nn} ${id}   built t3  |  ${existsSync(proto) ? 'prototype t3' : 'style frame'}`
    rows.push({ label, built, ref })
  }
  const url = (p: string): string =>
    'data:image/jpeg;base64,' +
    nativeImage
      .createFromBuffer(readFileSync(p))
      .resize({ width: 760 })
      .toJPEG(90)
      .toString('base64')
  const data = rows.map((r) => ({ label: r.label, built: url(r.built), ref: url(r.ref) }))
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } })
  await win.loadURL('about:blank')
  const png = (await win.webContents.executeJavaScript(
    `(async () => {
      const rows = ${JSON.stringify(data)};
      const W = 760, H = 428, L = 28, G = 12;
      const c = document.createElement('canvas');
      c.width = W * 2 + G * 3; c.height = rows.length * (H + L + G) + G;
      const x = c.getContext('2d');
      x.fillStyle = '#111'; x.fillRect(0, 0, c.width, c.height);
      x.font = '600 16px sans-serif'; x.fillStyle = '#ddd';
      const load = (src) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = src; });
      for (const [n, row] of rows.entries()) {
        const y = G + n * (H + L + G);
        x.fillText(row.label, G, y + 19);
        for (const [k, src] of [row.built, row.ref].entries()) { const i = await load(src); x.drawImage(i, G + k * (G + W), y + L, W, (W * i.height) / i.width); }
      }
      return c.toDataURL('image/png');
    })()`,
    true
  )) as string
  win.destroy()
  writeFileSync(out, Buffer.from(png.split(',')[1], 'base64'))
  console.log(`sheet: ${rows.length} rows -> ${out}`)
}
