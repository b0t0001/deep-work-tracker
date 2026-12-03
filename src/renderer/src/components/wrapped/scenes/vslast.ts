/**
 * `vslast`: last year and this year as one stack of ridgelines, a line per
 * week, Monday to Sunday, each day a bump as tall as its hours. The camera
 * flies low over last year's weeks, then climbs to look down this year's,
 * where the biggest week - the one the `week` slide names - is lit gold.
 *
 * Nod: Joy Division's *Unknown Pleasures*, whose cover is itself a data plot
 * (a pulsar's successive pulses). White lines on black, each ridge filled
 * with the ground so it hides the lines behind it: that occlusion is what
 * makes the stack read as a landscape rather than a tangle.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Fog,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  Scene,
  Vector3
} from 'three'
import { ridgeProfile, ridges } from '@shared/wrappedScenes/vslast'
import { FOG, HAZE, HERO_GLOW } from '../look'
import { drift, easeInOut, frameAt, freeCentre, houseCamera } from '../houseCamera'
import type { SceneFactory } from '../scene'

const SAMPLES = 104
const WIDTH = 9
/** World height of the year's tallest day. */
const PEAK = 2.6
const SPACING = 0.42
/** Empty weeks between the two years, so the change of year reads as a gap. */
const GAP = 5
const FLY_MS = 5200

const createScene: SceneFactory = (ctx) => {
  const { last, current, hero, peakDay } = ridges(ctx.allRows, ctx.year)
  const scale = peakDay > 0 ? PEAK / peakDay : 0
  const all = [...last, ...current]
  const zOf = (i: number): number => -(i + (i >= last.length ? GAP : 0)) * SPACING
  const heroIndex = last.length + hero
  const thisFront = zOf(last.length)
  const thisBack = zOf(all.length - 1)
  const depth = -thisBack + 20

  const scene = new Scene()
  scene.background = new Color(HAZE)
  scene.fog = new Fog(HAZE, depth * FOG.near * 0.6, depth * FOG.far)

  // Every ridge in two buffers: the ground-coloured fill under it, and its line.
  const fillPos = new Float32Array(all.length * SAMPLES * 2 * 3)
  const fillIdx: number[] = []
  const linePos = new Float32Array(all.length * (SAMPLES - 1) * 2 * 3)
  const lineCol = new Float32Array(linePos.length)
  // The hero ridge three times, a hair apart: WebGL lines are one pixel wide,
  // and the hero has to read as a thread of gold, not a hairline.
  const THREADS = [0, 0.018, -0.018]
  const heroPos = new Float32Array(THREADS.length * (SAMPLES - 1) * 2 * 3)
  const grey = new Color('#8b8f97')
  const white = new Color('#f4f4f2')
  let peakX = 0
  let peakY = 0
  all.forEach((week, r) => {
    const prof = ridgeProfile(week, SAMPLES)
    const z = zOf(r)
    const colour = r < last.length ? grey : white
    for (let s = 0; s < SAMPLES; s += 1) {
      const x = (s / (SAMPLES - 1) - 0.5) * WIDTH
      const y = prof[s] * scale
      const f = (r * SAMPLES + s) * 6
      fillPos.set([x, -0.02, z, x, y, z], f)
      if (s > 0) {
        const a = (r * SAMPLES + s - 1) * 2
        fillIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
        const l = (r * (SAMPLES - 1) + s - 1) * 6
        const px = ((s - 1) / (SAMPLES - 1) - 0.5) * WIDTH
        const py = prof[s - 1] * scale
        linePos.set([px, py, z, x, y, z], l)
        for (let k = 0; k < 2; k += 1) lineCol.set([colour.r, colour.g, colour.b], l + k * 3)
        if (r === heroIndex) {
          THREADS.forEach((dy, k) =>
            heroPos.set(
              [px, py + dy, z + 0.004, x, y + dy, z + 0.004],
              (k * (SAMPLES - 1) + s - 1) * 6
            )
          )
          if (y > peakY) {
            peakY = y
            peakX = x
          }
        }
      }
    }
  })

  const fillGeo = new BufferGeometry()
  fillGeo.setAttribute('position', new BufferAttribute(fillPos, 3))
  fillGeo.setIndex(fillIdx)
  const fillMat = new MeshBasicMaterial({
    color: HAZE,
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1
  })
  const fill = new Mesh(fillGeo, fillMat)
  scene.add(fill)

  const lineGeo = new BufferGeometry()
  lineGeo.setAttribute('position', new BufferAttribute(linePos, 3))
  lineGeo.setAttribute('color', new BufferAttribute(lineCol, 3))
  const lineMat = new LineBasicMaterial({ vertexColors: true })
  scene.add(new LineSegments(lineGeo, lineMat))

  // The hero ridge, its own draw call so it can come up to gold as you arrive.
  const heroGeo = new BufferGeometry()
  heroGeo.setAttribute('position', new BufferAttribute(heroPos, 3))
  const heroMat = new LineBasicMaterial({ color: new Color('#f4f4f2'), transparent: true })
  const heroLine = new LineSegments(heroGeo, heroMat)
  heroLine.renderOrder = 1
  scene.add(heroLine)
  const gold = new Color(HERO_GLOW)
  const plain = new Color('#f4f4f2')

  const camera = houseCamera()
  const eye = new Vector3()
  const target = new Vector3()
  const centre = freeCentre(ctx.textBox)
  function resize(w: number, h: number): void {
    frameAt(camera, w, h, centre)
  }
  resize(ctx.width, ctx.height)

  // Low over last year's first weeks, then up and over to look down this year.
  // Off to the side of the stack, so the flight keeps it on the free side of
  // the frame rather than sweeping its tails through the text.
  const startEye = new Vector3(-2.5, 1.1, 3)
  const startTarget = new Vector3(-2.5, 0.6, -6)
  const endTarget = new Vector3(peakX * 0.25, 0.6, (thisFront + thisBack) / 2 + 2.5)
  const endEye = new Vector3(-2, 17, thisFront + 13)
  const midEye = new Vector3(-2.5, 3.4, thisFront + 2)
  const midTarget = new Vector3(-2.5, 0.8, thisFront - 6)

  function pose(p: number): void {
    // Two legs: the flight over last year (to 60%), then the climb.
    if (p < 0.6) {
      const k = p / 0.6
      eye.lerpVectors(startEye, midEye, k)
      target.lerpVectors(startTarget, midTarget, k)
    } else {
      const k = easeInOut((p - 0.6) / 0.4)
      eye.lerpVectors(midEye, endEye, k)
      target.lerpVectors(new Vector3(-2.5, 0.8, thisFront - 6), endTarget, k)
    }
  }

  function light(p: number): void {
    const k = easeInOut((p - 0.7) / 0.3)
    heroMat.color.copy(plain).lerp(gold, k)
  }

  let skipped = false

  return {
    introMs: 0,
    frame(t) {
      const time = skipped ? t + FLY_MS : t
      // Smooth from rest to rest: the flight neither starts nor stops with a jolt.
      const p = easeInOut(time / FLY_MS)
      pose(p)
      light(p)
      drift(camera, eye, target, Math.max(0, time - FLY_MS) / 1000)
      ctx.renderer.render(scene, camera)
    },
    still() {
      pose(1)
      light(1)
      camera.position.copy(eye)
      camera.lookAt(target)
      ctx.renderer.render(scene, camera)
    },
    resize,
    skipIntro() {
      skipped = true
    },
    dispose() {
      for (const g of [fillGeo, lineGeo, heroGeo]) g.dispose()
      for (const m of [fillMat, lineMat, heroMat]) m.dispose()
    }
  }
}

export default createScene
