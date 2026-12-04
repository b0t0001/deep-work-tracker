/**
 * `output`: the unit's own word, assembling out of a drift of tiles.
 *
 * This is the **fallback** output scene. The slide looks for
 * `scenes/output-<unitKey>.ts` first, so a unit worth its own idea - words,
 * questions, slides - gets one; everything else lands here, and the year's
 * units are free text, so there will always be something that lands here.
 * What it can rely on is the only thing every unit has: its name.
 *
 * So the word is built out of tiles that fly in from the dark and settle into
 * it, left to right, as if it were being written. The tiles come from drawing
 * the word to a 2D canvas and reading which pixels it lit - which means it
 * works for any unit the user ever types, in any length, with no font asset,
 * no glyph geometry and no list of words anyone has to maintain.
 *
 * **It costs one draw call and stops working when it arrives.** The tiles are
 * one `InstancedMesh`; their matrices are rewritten only while the word is
 * assembling, and once it has, the only thing moving is the group's own slow
 * turn - which is free. A scene that kept writing 1,500 matrices a frame to
 * hold a word still would be the most expensive still picture in the story.
 */
import {
  BoxGeometry,
  Color,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  Scene
} from 'three'
import { DRIFT, HAZE, LENS } from '../look'
import type { SceneContext, WrappedScene } from '../scene'

const INTRO_MS = 2400
/** The canvas the word is drawn on, in pixels; one tile per sampled cell. */
const SHEET = { width: 440, height: 110, step: 3 }
/** World units per canvas pixel: what sets the word's size in the scene. */
const CELL = 0.42
/**
 * The tile itself, as a fraction of the gap between tiles.
 *
 * These are two different numbers and conflating them is what made the first
 * version a faint stencil: the cells are sampled every `SHEET.step` pixels, so
 * tiles stand three cells apart, and a cube one cell across is a third the
 * width of its own slot - sub-pixel once the camera is far enough back to
 * frame the whole word. Four fifths of the gap leaves a seam and fills the
 * letter.
 */
const BLOCK = CELL * SHEET.step * 0.8
/** How far a tile starts from where it lands. */
const SCATTER = 26

function ease(t: number): number {
  const x = Math.min(1, Math.max(0, t))
  return x * x * (3 - 2 * x)
}

/**
 * The lit cells of the word, as grid coordinates.
 *
 * Reading the canvas is the whole trick: it turns "any string the user has
 * ever typed as a unit" into geometry without a font file or a glyph library.
 */
function cellsOf(word: string): Array<[number, number]> {
  const canvas = document.createElement('canvas')
  canvas.width = SHEET.width
  canvas.height = SHEET.height
  const ctx = canvas.getContext('2d')
  if (ctx === null) return []
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  /* Sized to fit rather than typed: a unit is free text, so it may be one
     character or five words, and a fixed size would clip the long ones. */
  let size = 86
  ctx.font = `700 ${size}px Archivo, system-ui, sans-serif`
  const wide = ctx.measureText(word).width
  if (wide > SHEET.width * 0.92) {
    size = Math.max(14, Math.floor((size * SHEET.width * 0.92) / wide))
    ctx.font = `700 ${size}px Archivo, system-ui, sans-serif`
  }
  ctx.fillText(word, SHEET.width / 2, SHEET.height / 2)
  const pixels = ctx.getImageData(0, 0, SHEET.width, SHEET.height).data
  const cells: Array<[number, number]> = []
  for (let y = 0; y < SHEET.height; y += SHEET.step) {
    for (let x = 0; x < SHEET.width; x += SHEET.step) {
      if (pixels[(y * SHEET.width + x) * 4 + 3] > 140) cells.push([x, y])
    }
  }
  return cells
}

export default function output({
  renderer,
  width,
  height,
  slide,
  palette
}: SceneContext): WrappedScene {
  /* The unit alone, not the whole caption: the caption is already on the
     slide, and a scene that repeats it word for word is the same sentence
     twice in two sizes. */
  const word = slide.caption.split(' ')[0] ?? 'done'
  const cells = cellsOf(word)

  const scene = new Scene()
  scene.background = new Color(HAZE)
  const camera = new PerspectiveCamera(LENS.fov, width / height, LENS.near, LENS.far)

  const geometry = new BoxGeometry(BLOCK, BLOCK, BLOCK)
  const material = new MeshBasicMaterial({ vertexColors: false, color: 0xffffff })
  const count = Math.max(1, cells.length)
  const tiles = new InstancedMesh(geometry, material, count)
  const dummy = new Object3D()
  const tint = new Color()
  const lead = new Color(Object.values(palette.hues)[0] ?? '#ff2e88')
  const trail = new Color(Object.values(palette.hues)[1] ?? '#19d3ff')

  /* Where each tile lands, where it starts, and when it sets off. */
  const land = new Float32Array(count * 3)
  const from = new Float32Array(count * 3)
  const delay = new Float32Array(count)
  cells.forEach(([x, y], i) => {
    land[i * 3] = (x - SHEET.width / 2) * CELL
    land[i * 3 + 1] = (SHEET.height / 2 - y) * CELL
    land[i * 3 + 2] = (((i * 2654435761) % 1000) / 1000 - 0.5) * BLOCK
    const a = ((i * 2654435761) % 6283) / 1000
    const b = ((i * 40503) % 6283) / 1000
    from[i * 3] = land[i * 3] + Math.cos(a) * Math.cos(b) * SCATTER
    from[i * 3 + 1] = land[i * 3 + 1] + Math.sin(b) * SCATTER
    from[i * 3 + 2] = Math.sin(a) * Math.cos(b) * SCATTER
    /* Left to right, so the word reads as being written rather than as a
       cloud condensing. The last tenth is left for the final tiles to land. */
    delay[i] = (x / SHEET.width) * 0.55
    tint.copy(lead).lerp(trail, x / SHEET.width)
    tiles.setColorAt(i, tint)
  })
  if (tiles.instanceColor !== null) tiles.instanceColor.needsUpdate = true
  scene.add(tiles)

  /*
   * The word is fitted **across** the frame, which is a horizontal field of
   * view - and three.js only gives the vertical one. A first version divided
   * by `tan(halfFov * aspect)`, which is not the horizontal half-angle and is
   * not anything: the word came out three times the size of the window and
   * ran straight through the headline.
   */
  /* The word's own width, not the sheet's: a short unit leaves most of the
     canvas empty, and fitting the canvas would draw "words" at the size
     "questions reviewed" deserves. */
  let widest = 0
  for (let i = 0; i < count; i += 1) widest = Math.max(widest, Math.abs(land[i * 3]))
  const span = Math.max(CELL * 20, widest * 2 + BLOCK)
  const halfY = (LENS.fov * Math.PI) / 180 / 2
  let fit = 0
  let aimX = 0
  let aimY = 0
  const frame = (w: number, h: number): void => {
    const halfX = Math.atan(Math.tan(halfY) * (w / h))
    /*
     * **Low and to the right, not merely to the right.** `textBox` gives the
     * type the left two thirds of the middle band, and a word set beside it
     * either runs through the headline or has to shrink to a third of the
     * width to clear it. Below the band it can stay large: it takes two
     * fifths of the width, in the corner under the caption, which is the
     * emptiest part of every slide.
     */
    const visible = span / 0.8
    fit = visible / Math.tan(halfX)
    aimX = -visible * 0.44
    aimY = visible * (h / w) * 0.6
  }
  frame(width, height)

  const write = (p: number): void => {
    for (let i = 0; i < count; i += 1) {
      const t = ease((p - delay[i]) / Math.max(0.05, 1 - delay[i]))
      dummy.position.set(
        from[i * 3] + (land[i * 3] - from[i * 3]) * t,
        from[i * 3 + 1] + (land[i * 3 + 1] - from[i * 3 + 1]) * t,
        from[i * 3 + 2] + (land[i * 3 + 2] - from[i * 3 + 2]) * t
      )
      /* Tumbling on the way in and square when they land, which is what makes
         the arrival read as the tiles settling rather than as a fade. */
      dummy.rotation.set((1 - t) * 6, (1 - t) * 5, (1 - t) * 4)
      dummy.scale.setScalar(0.4 + 0.6 * t)
      dummy.updateMatrix()
      tiles.setMatrixAt(i, dummy.matrix)
    }
    tiles.instanceMatrix.needsUpdate = true
  }

  let skipped = false
  let settled = false

  const place = (progress: number, t: number): void => {
    const p = ease(progress)
    // Written once, then left alone: see the note at the top.
    if (!settled || p < 1) write(p)
    settled = p >= 1
    tiles.rotation.y = Math.sin(Math.max(0, t - INTRO_MS) * 0.0004) * DRIFT.orbit * 6
    camera.position.set(aimX, aimY, fit)
    camera.lookAt(aimX, aimY, 0)
  }

  const render = (): void => renderer.render(scene, camera)

  return {
    introMs: INTRO_MS,
    frame(t: number): void {
      place(skipped ? 1 : Math.min(1, t / INTRO_MS), t)
      render()
    },
    still(): void {
      place(1, INTRO_MS)
      render()
    },
    skipIntro(): void {
      skipped = true
    },
    resize(w: number, h: number): void {
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      frame(w, h)
    },
    dispose(): void {
      geometry.dispose()
      material.dispose()
      tiles.dispose()
    }
  }
}
