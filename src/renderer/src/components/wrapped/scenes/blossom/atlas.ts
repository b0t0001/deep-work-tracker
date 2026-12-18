/**
 * The blossom walk's one sprite atlas: every bloom, petal and leaf the scene
 * draws, once, in a 5 x 2 grid of 96 px cells (480 x 192). Shapes and colours
 * are the approved mockup's `lobeSprite`; the two soft cells are the same shape
 * drawn with the mockup's 5 px blur, for petals near the camera.
 */
import { CanvasTexture } from 'three'

const CELL = 96
const COLS = 5
const ROWS = 2

type Kind = 'bloom' | 'petal'
type Stops = [string, string, string]
type Name =
  | 'bloom0'
  | 'bloom1'
  | 'bloom2'
  | 'petal0'
  | 'petal1'
  | 'leaf'
  | 'gold'
  | 'goldBloom'
  | 'softBloom0'
  | 'softPetal0'
export type Uv = [number, number, number, number]

const BLOOM: Stops[] = [
  ['#e58bb3', '#f6b7d2', '#fff0f6'],
  ['#de7fab', '#f3acc9', '#ffe6f1'],
  ['#ea97bd', '#f9c3da', '#fff5f9']
]
const PETAL: Stops[] = [
  ['#ea8fb7', '#f7bcd5', '#fff1f7'],
  ['#e283ae', '#f4aecb', '#ffe9f2']
]
const LEAF: Stops = ['#7fae5a', '#a9cf7c', '#e2f5c4']
const GOLD: Stops = ['#ffd27a', '#ffe3a8', '#fff6dc']

/** [name, kind, colours, blur px], in grid order. */
const CELLS: [Name, Kind, Stops, number][] = [
  ['bloom0', 'bloom', BLOOM[0], 0.8],
  ['bloom1', 'bloom', BLOOM[1], 0.8],
  ['bloom2', 'bloom', BLOOM[2], 0.8],
  ['petal0', 'petal', PETAL[0], 0.8],
  ['petal1', 'petal', PETAL[1], 0.8],
  ['leaf', 'petal', LEAF, 0.8],
  ['gold', 'petal', GOLD, 0.8],
  ['goldBloom', 'bloom', GOLD, 0.8],
  ['softBloom0', 'bloom', BLOOM[0], 5],
  ['softPetal0', 'petal', PETAL[0], 5]
]

function lobe(q: CanvasRenderingContext2D, kind: Kind, col: Stops, blur: number): void {
  q.filter = `blur(${blur}px)`
  q.beginPath()
  for (let i = 0; i <= 200; i++) {
    const th = (i / 200) * 6.2832
    const r =
      kind === 'bloom'
        ? 40 * (0.55 + 0.45 * Math.pow(Math.abs(Math.cos(2.5 * th)), 0.7))
        : 40 * (1 / (1 + 0.9 * Math.abs(Math.sin(th)))) * (th < 3.14 ? 1 : 0.92)
    const x = Math.cos(th) * r
    const y = Math.sin(th) * r * (kind === 'bloom' ? 1 : 0.62)
    if (i) q.lineTo(x, y)
    else q.moveTo(x, y)
  }
  const gr = q.createRadialGradient(0, 0, 0, 0, 0, 40)
  gr.addColorStop(0, col[0])
  gr.addColorStop(0.6, col[1])
  gr.addColorStop(1, col[2])
  q.fillStyle = gr
  q.fill()
}

export function blossomAtlas(): {
  texture: CanvasTexture
  uv: Record<Name, Uv>
  canvas: HTMLCanvasElement
} {
  const w = CELL * COLS
  const h = CELL * ROWS
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const q = canvas.getContext('2d')
  if (q === null) throw new Error('blossomAtlas: no 2d context')
  const uv = {} as Record<Name, Uv>
  CELLS.forEach(([name, kind, col, blur], i) => {
    const x = (i % COLS) * CELL
    const y = Math.floor(i / COLS) * CELL
    q.save()
    q.translate(x + CELL / 2, y + CELL / 2)
    lobe(q, kind, col, blur)
    q.restore()
    // canvas rows run down, texture v runs up
    uv[name] = [x / w, 1 - (y + CELL) / h, (x + CELL) / w, 1 - y / h]
  })
  return { texture: new CanvasTexture(canvas), uv, canvas }
}
