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
  WebGLRenderTarget,
  type BufferGeometry,
  type Camera as Camera3D,
  type WebGLRenderer,
  type PerspectiveCamera as Camera,
  type Material,
  type Texture
} from 'three'
import { DRIFT, HAZE, HERO_GOLD, LENS } from './look'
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
  /** Always true now that every scene stands on `HAZE`: light adds. */
  dark: boolean
  bg: Color
  ink: Color
  /** Spectrum accents, without anything near gold - gold is the hero's alone. */
  hues: Color[]
}

/** Within this many degrees of the hero's gold, a spectrum colour would read as the hero. */
const GOLD_GUARD = 28

export function tones(p: ScenePalette): Tones {
  const bg = new Color(HAZE)
  const ink = new Color(p.text)
  const goldHue = hueOf(new Color(HERO_GOLD))
  const all = Object.values(p.hues).map((c) => new Color(c))
  const hues = all.filter((c) => Math.abs(((hueOf(c) - goldHue + 540) % 360) - 180) > GOLD_GUARD)
  return { dark: true, bg, ink, hues: hues.length > 0 ? hues : [new Color('#22d3ee')] }
}

function hueOf(c: Color): number {
  const hsl = { h: 0, s: 0, l: 0 }
  c.getHSL(hsl)
  return hsl.h * 360
}

/** The middle of the part of the frame the text leaves free, as an x fraction. */
export function openX(box: SceneContext['textBox']): number {
  return (box.left + box.right) / 2 < 0.5 ? (box.right + 1) / 2 : box.left / 2
}

/** Shift the frame so whatever the camera looks at lands at `x` across it, keeping the lens. */
export function aim(camera: Camera, x: number): void {
  // setViewOffset sets aspect to fullWidth / fullHeight, so the full view must
  // carry the camera's own aspect or every frame is stretched to a square's.
  const w = 1000 * camera.aspect
  camera.setViewOffset(w, 1000, -(x - 0.5) * w, 0, w, 1000)
}

/**
 * The first `aim`, which squashed the frame to a square's aspect and so
 * stretched everything about 2.3x across a wide stage.
 * shortcut: the output scenes were approved looking like this and are on hold;
 * move them to `aim` (and re-frame them, they come out narrower) when they are next touched.
 */
export function aimStretched(camera: Camera, x: number): void {
  camera.setViewOffset(1000, 1000, -(x - 0.5) * 1000, 0, 1000, 1000)
}

/**
 * The house drift (`DRIFT`): a sway about the subject whose speed never passes
 * `DRIFT.orbit` rad/s, and a bob of `DRIFT.bob` of the frame.
 */
export function drift(sec: number): { angle: number; bob: number } {
  const rate = 0.12
  return {
    angle: ((DRIFT.orbit * 0.9) / rate) * Math.sin(sec * rate),
    bob: DRIFT.bob * Math.sin(sec * 0.45)
  }
}

/** The spectrum colour nearest a hue in degrees (a green for a tick, a gold for a rocket). */
export function nearestHue(p: ScenePalette, degrees: number, fallback: string): Color {
  let best: Color | null = null
  let gap = Infinity
  const hsl = { h: 0, s: 0, l: 0 }
  for (const c of Object.values(p.hues)) {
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
 * The veil: the slide's own fill laid over the scene behind the text, so the
 * busiest frame still leaves the type on (very nearly) the fill it was checked
 * against for 4.5:1. Drawn last, in clip space.
 *
 * **It is an ellipse, not a rounded box.** It was the signed distance to the
 * text box, softened at the edges - and a box with soft corners still has
 * straight sides, which the eye finds at once over a lit scene. The user, of
 * the fireworks: *"make the mask around the text NOT a black rectangle, it's
 * kinda cutting off a lot of the fireworks"*.
 *
 * Normalised by each half-extent separately, so the ellipse takes the text
 * box's own proportions and needs no aspect correction - which is also what
 * the DOM scrim behind it does, so the two agree in shape.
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
uniform float uStrength;
varying vec2 vUv;
void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y);
  vec2 c = vec2(uBox.x + uBox.z, uBox.y + uBox.w) * 0.5;
  vec2 h = max(vec2(uBox.z - uBox.x, uBox.w - uBox.y) * 0.5, vec2(0.12));
  /* Full strength out to the box's own edge, then a long fade to nothing at
     a little over twice it. */
  float r = length((p - c) / (h * 1.15));
  float a = uStrength * (1.0 - smoothstep(0.8, 1.9, r));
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

export function stage(context: SceneContext, veilStrength = 0.9): Stage {
  const { renderer } = context
  const t = tones(context.palette)
  const scene = new Scene()
  scene.background = t.bg.clone()
  const camera = new PerspectiveCamera(
    LENS.fov,
    context.width / Math.max(1, context.height),
    LENS.near,
    LENS.far
  )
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

/**
 * Compile a scene's programs off the main thread, so a heavy shader does not
 * freeze the story while it builds.
 *
 * **It has to be compiled with a render target bound.** The host draws every
 * scene into one, and three.js keys a program partly on where it writes, so
 * compiling against the screen produces programs the first real frame throws
 * away and compiles again - which moves the block rather than removing it.
 * Measured on `course`: 1,426 ms inside `compileAsync`, then 1,337 ms in the
 * first render, 9 programs becoming 14. A 1x1 target is enough to match.
 *
 * Found independently by two builders on 12/04/2026 after `closing` shipped
 * without it, which is why it lives here rather than being written out a
 * fourth time.
 *
 * Resolves when every pair is ready; a scene draws nothing until then, over
 * the ground the host has already cleared to the slide's own colour. Give the
 * caller a deadline too, so a promise that never settles (no parallel-compile
 * extension, a lost context) means drawing on the old terms rather than not
 * at all.
 */
export function warmUp(
  renderer: WebGLRenderer,
  pairs: readonly (readonly [Scene, Camera3D])[]
): Promise<void> {
  const warm = new WebGLRenderTarget(1, 1)
  const was = renderer.getRenderTarget()
  renderer.setRenderTarget(warm)
  const all = Promise.all(pairs.map(([s, c]) => renderer.compileAsync(s, c)))
  renderer.setRenderTarget(was)
  return all.then(
    () => warm.dispose(),
    () => warm.dispose()
  )
}
