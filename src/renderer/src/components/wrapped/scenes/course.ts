/**
 * `course`: a hand-scroll landscape from Lingdong Huang's shan-shui-inf (MIT),
 * seed 20261205, frame A1 of the approved mockup
 * (`.superpowers/brainstorm/573-1796494276/content/shanshui-inf-A2.html`).
 *
 * The generator (`shanshui/gen.js`, vendored as JavaScript) writes the scroll
 * as SVG polylines in greys; `@shared/wrappedScenes/course` recolours each
 * chunk by depth. The polylines are parsed into `Path2D`s once per app run
 * and replayed onto four canvases - water, far, middle and near - at the
 * slide's device size, re-rasterised on resize (debounced), never per frame.
 * One full-screen draw composites them over white and multiplies by the
 * paper, as the mockup's `mix-blend-mode: multiply` does.
 *
 * Motion: the scroll is laid in far to near, one layer after another, the way
 * a brush lays a landscape down; then two mist bands drift across the ridge
 * feet at two speeds and the water strokes shimmer. Nothing else moves.
 *
 * Contrast: the left of the slide fades to paper as mist (the mockup's), so
 * does the strip under the footer's buttons, and
 * the ink fades 0.9 of the way to paper inside each measured text line plus
 * 2.5% W. No plate. Arrives by the ink transition.
 */
import {
  CanvasTexture,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector4,
  type Texture
} from 'three'
import { BANDS, SCROLL, SEED, VIEW, bandOf, keep, recolor } from '@shared/wrappedScenes/course'
import { paintScroll } from './shanshui/gen'
import { TEXT_LINES, lineRects, placeRects } from '../contrast'
import { warmUp } from '../sceneKitA'
import type { SceneFactory } from '../scene'

export const transitionIn = 'ink'

const INTRO_MS = 2300
/** When each layer starts and how long it takes: water and far together, then middle, then near. */
const LAYER_START = [0, 0, 650, 1300]
const LAYER_MS = 1000
const SKIP_EASE_MS = 350
const RESIZE_DEBOUNCE_MS = 200
const COMPILE_DEADLINE_MS = 700
/** Raster is capped here on its long side: four layers at 4K would be 130 MB for no visible gain. */
const MAX_RASTER = 2560

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x))
const smooth = (x: number): number => {
  x = clamp01(x)
  return x * x * (3 - 2 * x)
}
const easeOut = (x: number): number => 1 - Math.pow(1 - clamp01(x), 3)

type Mark =
  | { band: number; path: Path2D; fill: string | null; stroke: string | null; width: number }
  | { band: number; text: string; size: number; fill: string; x: number; y: number; deg: number }

const MARK =
  /<polyline points='([^']*)' style='fill:([^;]*);stroke:([^;]*);stroke-width:([^']*)'\/>|<text font-size='([^']*)'[^>]*style='fill:([^']*)'[^>]*transform='translate\(([^,]*),([^)]*)\) rotate\(([^)]*)\)'>([^<]*)<\/text>/g

let marks: Mark[] | null = null
/** Generated and parsed once per app run: the seed is fixed, so every visit draws the same scroll. */
function scroll(): Mark[] {
  if (marks !== null) return marks
  const t0 = performance.now()
  const out: Mark[] = []
  for (const c of paintScroll(SEED, SCROLL[0], SCROLL[1]).chunks) {
    if (!keep(c.x)) continue
    const band = bandOf(c.y)
    for (const m of recolor(c.svg, c.y).matchAll(MARK)) {
      if (m[1] !== undefined) {
        const path = new Path2D()
        const pts = m[1].trim().split(' ')
        pts.forEach((p, i) => {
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
  console.info(`[course] scroll generated in ${Math.round(performance.now() - t0)} ms`)
  return out
}

/** The crop `VIEW` sliced to fill w x h: the scale and offset from scroll units to pixels. */
function fit(w: number, h: number): { s: number; tx: number; ty: number } {
  const s = Math.max(w / VIEW.w, h / VIEW.h)
  return { s, tx: (w - VIEW.w * s) / 2 - VIEW.x * s, ty: (h - VIEW.h * s) / 2 - VIEW.y * s }
}

function rasterise(w: number, h: number): Texture[] {
  const t0 = performance.now()
  const { s, tx, ty } = fit(w, h)
  const textures: Texture[] = []
  const ctxs: CanvasRenderingContext2D[] = []
  for (let b = 0; b < BANDS; b++) {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const g = canvas.getContext('2d') as CanvasRenderingContext2D
    g.setTransform(s, 0, 0, s, tx, ty)
    g.miterLimit = 4 // SVG's default, not canvas's 10
    ctxs.push(g)
    const tex = new CanvasTexture(canvas)
    tex.premultiplyAlpha = true
    tex.generateMipmaps = false
    tex.minFilter = LinearFilter
    // once on the GPU the canvas is dead weight; a re-rasterise makes new ones
    tex.onUpdate = () => {
      canvas.width = canvas.height = 1
    }
    textures.push(tex)
  }
  for (const m of scroll()) {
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
  console.info(`[course] rasterised ${w}x${h} in ${Math.round(performance.now() - t0)} ms`)
  return textures
}

const VERT = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }
`

const FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uL0;uniform sampler2D uL1;uniform sampler2D uL2;uniform sampler2D uL3;
uniform vec4 uFade;uniform vec2 uRes;uniform vec2 uYMap;uniform float uT;uniform float uMotion;
uniform vec4 uRect[${TEXT_LINES.length}];
const vec3 PAPER=vec3(251.,251.,249.)/255.;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float vnoise(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);
}
float fbm(vec2 p){float a=0.,w=.5;for(int i=0;i<3;i++){a+=w*vnoise(p);p*=2.1;w*=.5;}return a;}
/** 1 on a measured text line, easing to 0 across 2.5% of the width around it. */
float quiet(){
  float pad=0.025*uRes.x,m=0.;
  for(int i=0;i<${TEXT_LINES.length};i++){
    vec4 r=uRect[i];
    vec2 o=max(max(r.xy-gl_FragCoord.xy,gl_FragCoord.xy-r.zw),0.);
    m=max(m,1.-smoothstep(0.,pad,length(o)));
  }
  return m;
}
/** A soft band of mist along scroll height y0, drifting at speed v. */
float mist(float sy,float x,float y0,float hw,float v,float seed){
  float d=(sy-y0)/hw;
  return exp(-d*d)*smoothstep(.3,.75,fbm(vec2(x*2.2-uT*v,sy/hw*.8+seed)));
}
void main(){
  vec2 uv=vUv;
  vec3 col=vec3(1.);
  // the water shimmers: a small sideways wobble on its own layer only
  vec2 wuv=uv+vec2(0.0011*uMotion*sin(uv.y*620.+uT*1.3),0.);
  vec4 c=texture2D(uL0,wuv)*uFade.x;col=c.rgb+col*(1.-c.a);
  c=texture2D(uL1,uv)*uFade.y;col=c.rgb+col*(1.-c.a);
  c=texture2D(uL2,uv)*uFade.z;col=c.rgb+col*(1.-c.a);
  c=texture2D(uL3,uv)*uFade.w;col=c.rgb+col*(1.-c.a);
  col*=PAPER;
  float sy=uYMap.x+(1.-uv.y)*uYMap.y;
  float x=uv.x*uRes.x/uRes.y;
  float m=max(.5*mist(sy,x,470.,34.,.012,0.),.4*mist(sy,x,575.,40.,.024,7.));
  col=mix(col,PAPER,m*uFade.w);
  // the mockup's left mist: paper at .97, .9 by 30%, gone by 52%
  float a=uv.x<.3?mix(.97,.9,uv.x/.3):mix(.9,0.,clamp((uv.x-.3)/.22,0.,1.));
  col=mix(col,PAPER,a);
  // the footer's Back / Next sit on the foreground trees: their feet go to mist
  col=mix(col,PAPER,0.85*(1.-smoothstep(.04,.15,uv.y)));
  col=mix(col,PAPER,0.9*quiet());
  gl_FragColor=vec4(col,1.);
}
`

const course: SceneFactory = (ctx) => {
  const { renderer } = ctx
  let width = Math.max(1, ctx.width)
  let height = Math.max(1, ctx.height)
  const rects = TEXT_LINES.map(() => new Vector4(-1e4, -1e4, -1e4, -1e4))
  const uniforms = {
    uL0: { value: null as Texture | null },
    uL1: { value: null as Texture | null },
    uL2: { value: null as Texture | null },
    uL3: { value: null as Texture | null },
    uFade: { value: new Vector4() },
    uRes: { value: new Vector2() },
    uYMap: { value: new Vector2() },
    uT: { value: 0 },
    uMotion: { value: 1 },
    uRect: { value: rects }
  }
  let layers: Texture[] = []
  const paint = (): void => {
    const ratio = renderer.getPixelRatio()
    const dw = Math.round(width * ratio)
    const dh = Math.round(height * ratio)
    const k = Math.min(1, MAX_RASTER / Math.max(dw, dh))
    for (const t of layers) t.dispose()
    layers = rasterise(Math.max(1, Math.round(dw * k)), Math.max(1, Math.round(dh * k)))
    uniforms.uL0.value = layers[0]
    uniforms.uL1.value = layers[1]
    uniforms.uL2.value = layers[2]
    uniforms.uL3.value = layers[3]
  }
  const layout = (): void => {
    const ratio = renderer.getPixelRatio()
    uniforms.uRes.value.set(Math.round(width * ratio), Math.round(height * ratio))
    // slice: the scroll's visible height, and where it starts, in scroll units
    const span = Math.min(VIEW.h, (VIEW.w * height) / width)
    uniforms.uYMap.value.set(VIEW.y + (VIEW.h - span) / 2, span)
  }
  layout()
  paint()

  const geo = new PlaneGeometry(2, 2)
  const mat = new ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    depthTest: false,
    depthWrite: false
  })
  const quad = new Mesh(geo, mat)
  quad.frustumCulled = false
  const scene = new Scene()
  scene.add(quad)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

  let ready = false
  const done = (): void => {
    ready = true
  }
  warmUp(renderer, [[scene, camera]]).then(done, done)

  const draw = (ms: number, motion: number): void => {
    if (!ready && ms < COMPILE_DEADLINE_MS) return
    ready = true
    placeRects(renderer, width, height, lineRects(), rects)
    const f = LAYER_START.map((s) => smooth((ms - s) / LAYER_MS))
    uniforms.uFade.value.set(f[0], f[1], f[2], f[3])
    uniforms.uT.value = motion * (ms / 1000)
    uniforms.uMotion.value = motion
    renderer.render(scene, camera)
  }

  let skipFrom: number | null = null
  let skipNeed = 0
  let lastT = 0
  let pending: ReturnType<typeof setTimeout> | null = null

  return {
    introMs: INTRO_MS,
    frame: (t) => {
      lastT = t
      // A skip eases the remainder of the laying-in rather than cutting to it.
      const offset = skipFrom === null ? 0 : skipNeed * easeOut((t - skipFrom) / SKIP_EASE_MS)
      draw(t + offset, 1)
    },
    still: () => draw(INTRO_MS + LAYER_MS, 0),
    skipIntro: () => {
      if (skipFrom !== null) return
      skipFrom = lastT
      skipNeed = Math.max(0, INTRO_MS - lastT)
    },
    resize: (w, h) => {
      width = Math.max(1, w)
      height = Math.max(1, h)
      layout()
      // the old layers stretch for a moment; re-rasterising per resize event would stall the drag
      if (pending !== null) clearTimeout(pending)
      pending = setTimeout(() => {
        pending = null
        paint()
      }, RESIZE_DEBOUNCE_MS)
    },
    dispose: () => {
      if (pending !== null) clearTimeout(pending)
      for (const t of layers) t.dispose()
      geo.dispose()
      mat.dispose()
    }
  }
}

export default course
