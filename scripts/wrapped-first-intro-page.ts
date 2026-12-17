/**
 * The page half of `wrapped-first-intro.ts`: the fireworks scene, one frame at
 * a time, on a renderer set up the way `Stage.tsx` sets its own up.
 *
 * `window.shot(t)` draws the frame the scene would draw `t` ms after the slide
 * appeared and hands back a PNG. Nothing is timed: the scene's clock is the
 * argument, so a frame 120 ms into the intro is drawn as exactly that however
 * long the page took to get there. That is the whole reason this exists - the
 * shoot harness waits for a dashboard to settle, by which time `first`'s clock
 * reads about 16 s and every intro frame is long gone.
 */
import { Color, DataTexture, NoToneMapping, Vector2, WebGLRenderer } from 'three'
import { PALETTE, slideLook } from '../src/shared/wrappedPalette'
import first from '../src/renderer/src/components/wrapped/scenes/first'
import type { SceneContext } from '../src/renderer/src/components/wrapped/scene'

const width = Number(new URLSearchParams(location.search).get('w') ?? 1600)
const height = Number(new URLSearchParams(location.search).get('h') ?? 900)

const renderer = new WebGLRenderer({
  antialias: false,
  alpha: false,
  // Without this the drawing buffer is empty by the time `toDataURL` reads it.
  preserveDrawingBuffer: true
})
renderer.setPixelRatio(1)
renderer.toneMapping = NoToneMapping
renderer.setSize(width, height, false)
document.body.appendChild(renderer.domElement)

const look = slideLook('first')
const ground = new Color(look.background)
renderer.setClearColor(ground, 1)

/*
 * `first` reads the renderer, the palette and the text box and nothing else
 * from its context; the slide and the rows are what the host would hand it and
 * are never touched, so they are left empty rather than faked.
 */
const scene = first({
  renderer,
  width,
  height,
  palette: { ...look, hues: PALETTE },
  // Wrapped.tsx's own fallback box, which is what a slide gets before its text
  // has been measured.
  textBox: { left: 0.04, top: 0.27, right: 0.66, bottom: 0.71 },
  rows: [],
  allRows: [],
  year: 2026,
  // An empty letter mask: these frames are the intro, before any text is shown.
  textMask: {
    uTextMask: {
      value: Object.assign(new DataTexture(new Uint8Array(4), 1, 1), { needsUpdate: true })
    },
    uTextMaskSize: { value: new Vector2(1, 1) }
  }
} as unknown as SceneContext)

declare global {
  interface Window {
    shot: (t: number) => string
    still: () => string
  }
}
window.shot = (t: number): string => {
  renderer.setRenderTarget(null)
  renderer.clear()
  scene.frame(t)
  return renderer.domElement.toDataURL('image/png')
}
window.still = (): string => {
  renderer.setRenderTarget(null)
  renderer.clear()
  scene.still()
  return renderer.domElement.toDataURL('image/png')
}
