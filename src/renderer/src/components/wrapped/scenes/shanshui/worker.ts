/**
 * The course scroll, generated and rasterised off the main thread: about
 * 0.9 s to generate and 0.9 s to draw, either of which on the main thread
 * stalls the ink transition into the slide.
 *
 * Asked for a size, it answers with the four depth layers (water, far,
 * middle, near) as premultiplied RGBA rows, top row first, ready to upload
 * as they are. The parsed scroll is kept, so later sizes only re-draw.
 */
import { BANDS, SCROLL, SEED, VIEW, bandOf, keep, recolor } from '@shared/wrappedScenes/course'
import { paintScroll } from './gen'

export interface LayerRequest {
  id: number
  w: number
  h: number
}
export interface LayerReply {
  id: number
  w: number
  h: number
  layers: Uint8Array[]
  generateMs: number
  rasteriseMs: number
}

type Mark =
  | { band: number; path: Path2D; fill: string | null; stroke: string | null; width: number }
  | { band: number; text: string; size: number; fill: string; x: number; y: number; deg: number }

const MARK =
  /<polyline points='([^']*)' style='fill:([^;]*);stroke:([^;]*);stroke-width:([^']*)'\/>|<text font-size='([^']*)'[^>]*style='fill:([^']*)'[^>]*transform='translate\(([^,]*),([^)]*)\) rotate\(([^)]*)\)'>([^<]*)<\/text>/g

let marks: Mark[] | null = null
function scroll(): Mark[] {
  if (marks !== null) return marks
  const out: Mark[] = []
  for (const c of paintScroll(SEED, SCROLL[0], SCROLL[1]).chunks) {
    if (!keep(c.x)) continue
    const band = bandOf(c.y)
    for (const m of recolor(c.svg, c.y).matchAll(MARK)) {
      if (m[1] !== undefined) {
        const path = new Path2D()
        m[1]
          .trim()
          .split(' ')
          .forEach((p, i) => {
            const [x, y] = p.split(',').map(Number)
            if (i === 0) path.moveTo(x, y)
            else path.lineTo(x, y)
          })
        const width = Number(m[4])
        out.push({
          band,
          path,
          fill: m[2] === 'none' ? null : m[2],
          stroke: m[3] === 'none' || !(width > 0) ? null : m[3],
          width
        })
      } else {
        out.push({
          band,
          text: m[10],
          size: Number(m[5]),
          fill: m[6],
          x: Number(m[7]),
          y: Number(m[8]),
          deg: Number(m[9])
        })
      }
    }
  }
  marks = out
  return out
}

function rasterise(w: number, h: number, all: Mark[]): Uint8Array[] {
  // the crop `VIEW` sliced to fill w x h
  const s = Math.max(w / VIEW.w, h / VIEW.h)
  const tx = (w - VIEW.w * s) / 2 - VIEW.x * s
  const ty = (h - VIEW.h * s) / 2 - VIEW.y * s
  const ctxs: OffscreenCanvasRenderingContext2D[] = []
  for (let b = 0; b < BANDS; b++) {
    const g = new OffscreenCanvas(w, h).getContext('2d') as OffscreenCanvasRenderingContext2D
    g.setTransform(s, 0, 0, s, tx, ty)
    g.miterLimit = 4 // SVG's default, not canvas's 10
    ctxs.push(g)
  }
  for (const m of all) {
    const g = ctxs[m.band]
    if ('path' in m) {
      if (m.fill !== null) {
        g.fillStyle = m.fill
        g.fill(m.path)
      }
      if (m.stroke !== null) {
        g.strokeStyle = m.stroke
        g.lineWidth = m.width
        g.stroke(m.path)
      }
    } else {
      g.save()
      g.translate(m.x, m.y)
      g.rotate((m.deg * Math.PI) / 180)
      g.font = `${m.size}px Verdana`
      g.textAlign = 'center'
      g.fillStyle = m.fill
      g.fillText(m.text, 0, 0)
      g.restore()
    }
  }
  return ctxs.map((g) => {
    // getImageData is straight alpha; the shader composites premultiplied
    const d = new Uint8Array(g.getImageData(0, 0, w, h).data.buffer)
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3] / 255
      d[i] = Math.round(d[i] * a)
      d[i + 1] = Math.round(d[i + 1] * a)
      d[i + 2] = Math.round(d[i + 2] * a)
    }
    return d
  })
}

self.onmessage = (e: MessageEvent<LayerRequest>): void => {
  const { id, w, h } = e.data
  const t0 = performance.now()
  const all = scroll()
  const t1 = performance.now()
  const layers = rasterise(w, h, all)
  const reply: LayerReply = {
    id,
    w,
    h,
    layers,
    generateMs: Math.round(t1 - t0),
    rasteriseMs: Math.round(performance.now() - t1)
  }
  ;(self as unknown as Worker).postMessage(
    reply,
    layers.map((l) => l.buffer)
  )
}
