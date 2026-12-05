/**
 * `course`: a hand-scroll landscape from Lingdong Huang's shan-shui-inf (MIT),
 * seed 20261205, frame A1 of the approved mockup
 * (`.superpowers/brainstorm/573-1796494276/content/shanshui-inf-A2.html`).
 *
 * The generator (`shanshui/gen.js`, vendored as JavaScript) writes the scroll
 * as SVG polylines in greys; `@shared/wrappedScenes/course` recolours each
 * chunk by depth. All of that, and drawing it onto four layers - water, far,
 * middle and near - happens in a worker (`shanshui/worker.ts`): about 1.8 s of
 * work that on the main thread stalled the transition into the slide. It is
 * started when Wrapped opens (`prepare`), the layers for the last size asked
 * for are kept, so a revisit costs four texture uploads, one a frame. One
 * full-screen draw composites them over white and multiplies by the paper,
 * as the mockup's `mix-blend-mode: multiply` does.
 *
 * Motion: once the layers land the scroll is laid in far to near, one layer
 * after another; then two mist bands drift across the ridge feet at two speeds
 * and the water strokes shimmer. Until they land the slide is paper, and the
 * text does not wait for them past `introMs`.
 *
 * Contrast: the left of the slide fades to paper as mist (the mockup's), so
 * does the strip under the footer's buttons, and the ink fades 0.9 of the way
 * to paper inside each measured text line plus 2.5% W. No plate. Arrives by
 * the ink transition.
 */
import {
  DataTexture,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector4,
  type Texture
} from 'three'
import { VIEW } from '@shared/wrappedScenes/course'
import type { LayerReply, LayerRequest } from './shanshui/worker'
import { TEXT_LINES, lineRects, placeRects } from '../contrast'
import { warmUp } from '../sceneKitA'
import type { SceneFactory } from '../scene'

export const transitionIn = 'ink'

const INTRO_MS = 2300
/** When each layer starts, after the layers land: water and far together, then middle, then near. */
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

/** The raster size for a drawing of device size dw x dh. */
const rasterSize = (dw: number, dh: number): [number, number] => {
  const k = Math.min(1, MAX_RASTER / Math.max(dw, dh, 1))
  return [Math.max(1, Math.round(dw * k)), Math.max(1, Math.round(dh * k))]
}

let worker: Worker | null = null
let nextId = 0
const waiting = new Map<
  number,
  { resolve: (r: LayerReply) => void; reject: (e: unknown) => void }
>()
/** One size is kept: the last one asked for, which is the stage's. */
let cache: { key: string; layers: Promise<LayerReply> } | null = null

function layersFor(w: number, h: number): Promise<LayerReply> {
  const key = `${w}x${h}`
  if (cache?.key === key) return cache.layers
  if (worker === null) {
    worker = new Worker(new URL('./shanshui/worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<LayerReply>) => {
      const r = e.data
      console.info(
        `[course] ${r.w}x${r.h}: generated in ${r.generateMs} ms, rasterised in ${r.rasteriseMs} ms (worker)`
      )
      waiting.get(r.id)?.resolve(r)
      waiting.delete(r.id)
    }
    worker.onerror = (e) => {
      console.error('course: the scroll worker failed', e.message)
      for (const w of waiting.values()) w.reject(e)
      waiting.clear()
      cache = null
    }
  }
  const id = nextId++
  const layers = new Promise<LayerReply>((resolve, reject) => waiting.set(id, { resolve, reject }))
  worker.postMessage({ id, w, h } satisfies LayerRequest)
  cache = { key, layers }
  return layers
}

let prepTimer: ReturnType<typeof setTimeout> | null = null
/** Wrapped calls this when it opens and on resize, with the stage's device size. */
export function prepare(dw: number, dh: number): void {
  if (prepTimer !== null) clearTimeout(prepTimer)
  prepTimer = setTimeout(() => {
    prepTimer = null
    void layersFor(...rasterSize(dw, dh)).catch(() => undefined)
  }, RESIZE_DEBOUNCE_MS)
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
  // the layers arrive top row first
  vec2 uv=vec2(vUv.x,1.-vUv.y);
  vec3 col=vec3(1.);
  // the water shimmers: a small sideways wobble on its own layer only
  vec2 wuv=uv+vec2(0.0011*uMotion*sin(uv.y*620.+uT*1.3),0.);
  vec4 c=texture2D(uL0,wuv)*uFade.x;col=c.rgb+col*(1.-c.a);
  c=texture2D(uL1,uv)*uFade.y;col=c.rgb+col*(1.-c.a);
  c=texture2D(uL2,uv)*uFade.z;col=c.rgb+col*(1.-c.a);
  c=texture2D(uL3,uv)*uFade.w;col=c.rgb+col*(1.-c.a);
  col*=PAPER;
  float sy=uYMap.x+uv.y*uYMap.y;
  float x=uv.x*uRes.x/uRes.y;
  float m=max(.5*mist(sy,x,470.,34.,.012,0.),.4*mist(sy,x,575.,40.,.024,7.));
  col=mix(col,PAPER,m*uFade.w);
  // the mockup's left mist: paper at .97, .9 by 30%, gone by 52%
  float a=uv.x<.3?mix(.97,.9,uv.x/.3):mix(.9,0.,clamp((uv.x-.3)/.22,0.,1.));
  col=mix(col,PAPER,a);
  // the footer's Back / Next sit on the foreground trees: their feet go to mist
  col=mix(col,PAPER,0.85*(1.-smoothstep(.04,.15,vUv.y)));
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
  const slots = [uniforms.uL0, uniforms.uL1, uniforms.uL2, uniforms.uL3]
  let disposed = false
  /** Textures on screen, and the set still being uploaded one a frame. */
  let shown: DataTexture[] = []
  let incoming: DataTexture[] = []
  let uploaded = 0
  /** Host time the layers first went on screen; the laying-in runs from here. */
  let readyAt: number | null = null
  let reduced = false

  const request = (): void => {
    const ratio = renderer.getPixelRatio()
    const [w, h] = rasterSize(Math.round(width * ratio), Math.round(height * ratio))
    layersFor(w, h).then(
      (r) => {
        if (disposed || r.w !== w || r.h !== h) return
        for (const t of incoming) t.dispose()
        incoming = r.layers.map((d) => {
          const tex = new DataTexture(d, r.w, r.h, RGBAFormat)
          tex.minFilter = LinearFilter
          tex.magFilter = LinearFilter
          tex.needsUpdate = true
          return tex
        })
        uploaded = 0
        // with no loop running, nobody else would draw what just landed
        if (reduced) ctx.redraw?.()
      },
      () => undefined
    )
  }
  /** Upload the incoming layers, `perCall` at a time; swap them in when all are up. */
  const upload = (perCall: number): boolean => {
    if (incoming.length === 0) return false
    for (let n = 0; n < perCall && uploaded < incoming.length; n++)
      renderer.initTexture(incoming[uploaded++])
    if (uploaded < incoming.length) return false
    for (const t of shown) t.dispose()
    shown = incoming
    incoming = []
    shown.forEach((t, i) => (slots[i].value = t))
    return true
  }

  const layout = (): void => {
    const ratio = renderer.getPixelRatio()
    uniforms.uRes.value.set(Math.round(width * ratio), Math.round(height * ratio))
    // slice: the scroll's visible height, and where it starts, in scroll units
    const span = Math.min(VIEW.h, (VIEW.w * height) / width)
    uniforms.uYMap.value.set(VIEW.y + (VIEW.h - span) / 2, span)
  }
  layout()
  request()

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

  let compiled = false
  const done = (): void => {
    compiled = true
  }
  warmUp(renderer, [[scene, camera]]).then(done, done)

  /** `ms` is time since the layers went on screen, or null while they have not. */
  const draw = (ms: number | null, motion: number, t: number): void => {
    if (!compiled && t < COMPILE_DEADLINE_MS) return
    compiled = true
    placeRects(renderer, width, height, lineRects(), rects)
    const f = LAYER_START.map((s) => (ms === null ? 0 : smooth((ms - s) / LAYER_MS)))
    uniforms.uFade.value.set(f[0], f[1], f[2], f[3])
    uniforms.uT.value = motion * (t / 1000)
    uniforms.uMotion.value = motion
    renderer.render(scene, camera)
  }

  let skipped = false
  let skipFrom = 0
  let skipNeed = 0
  let lastT = 0
  let pending: ReturnType<typeof setTimeout> | null = null

  return {
    introMs: INTRO_MS,
    frame: (t) => {
      lastT = t
      if (upload(1) && readyAt === null) {
        readyAt = t
        if (skipped) {
          skipFrom = t
          skipNeed = INTRO_MS
        }
      }
      // A skip eases the remainder of the laying-in rather than cutting to it.
      const offset = skipped ? skipNeed * easeOut((t - skipFrom) / SKIP_EASE_MS) : 0
      draw(readyAt === null ? null : t - readyAt + offset, 1, t)
    },
    still: () => {
      reduced = true
      upload(slots.length)
      if (shown.length > 0) readyAt ??= 0
      draw(readyAt === null ? null : INTRO_MS + LAYER_MS, 0, COMPILE_DEADLINE_MS)
    },
    skipIntro: () => {
      if (skipped) return
      skipped = true
      if (readyAt === null) return // eased in from when the layers land
      skipFrom = lastT
      skipNeed = Math.max(0, INTRO_MS - (lastT - readyAt))
    },
    resize: (w, h) => {
      width = Math.max(1, w)
      height = Math.max(1, h)
      layout()
      // the old layers stretch until the new ones land
      if (pending !== null) clearTimeout(pending)
      pending = setTimeout(() => {
        pending = null
        request()
      }, RESIZE_DEBOUNCE_MS)
    },
    dispose: () => {
      disposed = true
      if (pending !== null) clearTimeout(pending)
      for (const t of [...shown, ...incoming]) t.dispose()
      geo.dispose()
      mat.dispose()
    }
  }
}
export default course
