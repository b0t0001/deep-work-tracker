/**
 * What the output scenes and the fireworks share: a stage (scene, camera,
 * the veil that keeps text readable, disposal), seeded randomness, colours
 * and glyph atlases. Kept outside `scenes/` so the loader never mistakes it
 * for a slide's scene.
 */
import {
  CanvasTexture,
  Color,
  LinearFilter,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  type BufferGeometry,
  type Material,
  type Texture
} from 'three'
import type { SceneContext, ScenePalette } from './scene'

/** mulberry32: a small seeded generator, so a scene draws the same every time. */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function hashSeed(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

export const smooth = (x: number): number => {
  const c = Math.min(1, Math.max(0, x))
  return c * c * (3 - 2 * c)
}

export interface Tones {
  /** The fill is dark: light adds (additive blending). Otherwise things are painted on it. */
  dark: boolean
  bg: Color
  ink: Color
  /** Spectrum colours, pulled toward the ink on a light fill so they read against it. */
  hues: Color[]
}

export function tones(p: ScenePalette): Tones {
  const bg = new Color(p.background)
  const ink = new Color(p.text)
  const hsl = { h: 0, s: 0, l: 0 }
  bg.getHSL(hsl)
  const dark = hsl.l < 0.3
  const hues = (p.spectrum.length > 0 ? p.spectrum : [p.headline]).map((c) => {
    const col = new Color(c)
    return dark ? col : col.lerp(ink, 0.55)
  })
  return { dark, bg, ink, hues }
}

/** The spectrum colour nearest a hue in degrees (a green for a tick, a gold for a rocket). */
export function nearestHue(p: ScenePalette, degrees: number, fallback: string): Color {
  let best: Color | null = null
  let gap = Infinity
  const hsl = { h: 0, s: 0, l: 0 }
  for (const c of p.spectrum) {
    const col = new Color(c)
    col.getHSL(hsl)
    if (hsl.s < 0.25) continue
    const d = Math.abs(((hsl.h * 360 - degrees + 540) % 360) - 180)
    if (d < gap) {
      gap = d
      best = col
    }
  }
  return best !== null && gap < 50 ? best : new Color(fallback)
}

/*
 * The veil: the slide's own fill laid over the scene inside the text box, with
 * a soft edge, so the busiest frame still leaves the text on (very nearly) the
 * fill it was checked against for 4.5:1. Drawn last, in clip space.
 */
const VEIL_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`
const VEIL_FRAG = `
uniform vec3 uColor;
uniform vec4 uBox;
uniform float uAspect;
uniform float uStrength;
varying vec2 vUv;
void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y);
  vec2 c = vec2(uBox.x + uBox.z, uBox.y + uBox.w) * 0.5;
  vec2 h = vec2(uBox.z - uBox.x, uBox.w - uBox.y) * 0.5 + 0.02;
  vec2 d = abs(p - c) - h;
  d.x *= uAspect;
  float dist = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  float a = uStrength * (1.0 - smoothstep(0.0, 0.16, dist));
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}
`

export interface Stage {
  scene: Scene
  camera: PerspectiveCamera
  tones: Tones
  /** World units to pixels at unit depth, for point sprites: multiply by size / depth. */
  pointScale: () => number
  track: <T extends BufferGeometry | Material | Texture>(thing: T) => T
  /** Fade the veil, for a scene whose intro runs before the text is there. */
  veil: (strength: number) => void
  render: () => void
  resize: (width: number, height: number) => void
  dispose: () => void
}

export function stage(context: SceneContext, fov = 50, veilStrength = 0.9): Stage {
  const { renderer } = context
  const t = tones(context.palette)
  const scene = new Scene()
  scene.background = t.bg.clone()
  const camera = new PerspectiveCamera(fov, context.width / Math.max(1, context.height), 0.1, 400)
  const owned: Array<BufferGeometry | Material | Texture> = []
  const track = <T extends BufferGeometry | Material | Texture>(thing: T): T => {
    owned.push(thing)
    return thing
  }
  let height = context.height
  const box = context.textBox
  const veilMat = track(
    new ShaderMaterial({
      vertexShader: VEIL_VERT,
      fragmentShader: VEIL_FRAG,
      uniforms: {
        uColor: { value: t.bg.clone() },
        uBox: { value: [box.left, box.top, box.right, box.bottom] },
        uAspect: { value: context.width / Math.max(1, context.height) },
        uStrength: { value: veilStrength }
      },
      transparent: true,
      depthTest: false,
      depthWrite: false
    })
  )
  const veil = new Mesh(track(new PlaneGeometry(2, 2)), veilMat)
  veil.frustumCulled = false
  veil.renderOrder = 1000
  scene.add(veil)
  return {
    scene,
    camera,
    tones: t,
    pointScale: () =>
      (height * renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * Math.PI) / 360)),
    track,
    veil: (strength) => {
      veilMat.uniforms.uStrength.value = strength
    },
    render: () => renderer.render(scene, camera),
    resize: (w, h) => {
      height = h
      camera.aspect = w / Math.max(1, h)
      camera.updateProjectionMatrix()
      veilMat.uniforms.uAspect.value = camera.aspect
    },
    dispose: () => {
      for (const thing of owned) thing.dispose()
      owned.length = 0
      scene.clear()
    }
  }
}

/**
 * Characters drawn into a square grid on a canvas, white on transparent, for a
 * point shader to sample by index. `draw` paints a cell itself when a font
 * glyph will not do (the tick).
 */
export interface Atlas {
  texture: CanvasTexture
  cols: number
  index: Map<string, number>
}

export function glyphAtlas(
  chars: readonly string[],
  font: string,
  cell = 64,
  /** Bake a soft glow round each glyph, so a point reads as lit rather than printed. */
  glow = false,
  draw?: (g: CanvasRenderingContext2D, ch: string, x: number, y: number, cell: number) => boolean
): Atlas {
  const cols = Math.max(1, Math.ceil(Math.sqrt(chars.length)))
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = cols * cell
  const g = canvas.getContext('2d')
  const index = new Map<string, number>()
  if (g !== null) {
    g.fillStyle = '#fff'
    g.strokeStyle = '#fff'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = font
    if (glow) {
      g.shadowColor = 'rgba(255,255,255,0.85)'
      g.shadowBlur = cell * 0.16
    }
    chars.forEach((ch, i) => {
      index.set(ch, i)
      const x = (i % cols) * cell
      const y = Math.floor(i / cols) * cell
      if (draw?.(g, ch, x, y, cell) === true) return
      g.fillText(ch, x + cell / 2, y + cell * 0.54, cell * (glow ? 0.7 : 0.92))
    })
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.minFilter = LinearFilter
  texture.generateMipmaps = false
  return { texture, cols, index }
}

/** The GLSL that reads one atlas cell from `gl_PointCoord` (top-down) into a texture uv. */
export const ATLAS_UV = `
vec2 atlasUv(float glyph, vec2 pc, float cols) {
  vec2 cell = vec2(mod(glyph, cols), floor(glyph / cols));
  return vec2((cell.x + pc.x) / cols, 1.0 - (cell.y + pc.y) / cols);
}
`

/** A shader hash, 0-1, for per-point randomness that needs no attribute. */
export const HASH = `
float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}
`
