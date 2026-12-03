/**
 * What the peak and course scenes share: the house camera framed beside the
 * slide's text, the drift, a full-frame painted backdrop, and disposal. Named
 * for its group so it collides with nobody else's.
 */
import {
  Color,
  Fog,
  Material,
  Mesh,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Texture,
  type IUniform
} from 'three'
import { DRIFT, FOG, HAZE, LENS } from './look'
import type { SceneContext } from './scene'

type TextBox = SceneContext['textBox']

/**
 * The centre of the largest stretch of frame the text leaves free, and how
 * much of the frame that stretch is. The scene's subject is framed there, so
 * its busiest part stays out from under the words.
 */
export function freeArea(box: TextBox): { x: number; y: number; scale: number } {
  const options = [
    { x: box.right / 2 + 0.5, y: 0.5, w: 1 - box.right, h: 1 },
    { x: box.left / 2, y: 0.5, w: box.left, h: 1 },
    { x: 0.5, y: box.top / 2, w: 1, h: box.top },
    { x: 0.5, y: (1 + box.bottom) / 2, w: 1, h: 1 - box.bottom }
  ]
  const best = options.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a))
  // Never framed so small it reads as a thumbnail: past 60% of the frame the
  // subject may share the corner of the text, which the calm mask covers.
  return { x: best.x, y: best.y, scale: Math.max(0.6, Math.min(best.w, best.h)) }
}

/** The house lens, with its centre moved onto the free area. */
export function houseCamera(width: number, height: number, box: TextBox): PerspectiveCamera {
  const camera = new PerspectiveCamera(LENS.fov, width / height, LENS.near, LENS.far)
  frame(camera, width, height, box)
  return camera
}

export function frame(
  camera: PerspectiveCamera,
  width: number,
  height: number,
  box: TextBox
): void {
  const free = freeArea(box)
  camera.aspect = width / height
  camera.setViewOffset(
    width,
    height,
    (0.5 - free.x) * width,
    (0.5 - free.y) * height,
    width,
    height
  )
  camera.updateProjectionMatrix()
}

/**
 * The drift every scene settles to: a sway of the orbit, never faster than
 * `DRIFT.orbit` radians a second, and a bob of `DRIFT.bob` of the frame.
 */
export function drift(t: number): { orbit: number; bob: number } {
  const w = 0.3
  const a = DRIFT.orbit / w
  return { orbit: a * Math.sin(t * 0.001 * w), bob: DRIFT.bob * Math.sin(t * 0.001 * 0.9) }
}

/** A scene fogged into `HAZE` over `depth` world units. */
export function hazeScene(depth: number): Scene {
  const scene = new Scene()
  scene.background = new Color(HAZE)
  scene.fog = new Fog(HAZE, FOG.near * depth, FOG.far * depth)
  return scene
}

/**
 * GLSL shared by the painted backdrops: hash, value noise, fbm, the calm mask.
 * The hash is arithmetic, not the usual `sin` one: `sin` of a large argument
 * loses precision on the GPU and the noise breaks into visible squares.
 */
export const GLSL_NOISE = /* glsl */ `
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0; float a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; }
  return v;
}
// 1 where the slide's text sits, where motion and contrast calm down.
uniform vec4 textBox;
uniform vec2 resolution;
float calm() {
  vec2 s = gl_FragCoord.xy / resolution;
  s.y = 1.0 - s.y;
  /* An ellipse on the text box's own proportions, not the box itself: a
     rectangle feathered at the edges still has straight sides, and over a lit
     scene that reads as a panel laid on top - the user's "black rectangle".
     Same figures as sceneKitA's veil and the DOM scrim, so all three agree. */
  vec2 c = (textBox.xy + textBox.zw) * 0.5;
  vec2 h = max((textBox.zw - textBox.xy) * 0.5, vec2(0.12));
  return 1.0 - smoothstep(0.8, 1.9, length((s - c) / (h * 1.15)));
}
`

export function calmUniforms(
  width: number,
  height: number,
  box: TextBox,
  pixelRatio: number
): Record<string, IUniform> {
  return {
    textBox: { value: [box.left, box.top, box.right, box.bottom] },
    resolution: { value: [width * pixelRatio, height * pixelRatio] }
  }
}

/** A full-frame quad behind everything, drawn by `fragment`. */
export function backdrop(
  fragment: string,
  uniforms: Record<string, IUniform>
): Mesh<PlaneGeometry, ShaderMaterial> {
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.0); }
    `,
    fragmentShader: fragment,
    depthWrite: false,
    depthTest: false,
    fog: false
  })
  const mesh = new Mesh(new PlaneGeometry(2, 2), material)
  mesh.frustumCulled = false
  mesh.renderOrder = -1
  return mesh
}

/** Free every geometry, material and texture under `root`. */
export function disposeAll(root: Object3D): void {
  root.traverse((o) => {
    const mesh = o as Mesh
    mesh.geometry?.dispose()
    const materials = ([] as Material[]).concat((mesh.material as Material | Material[]) ?? [])
    for (const m of materials) {
      for (const v of Object.values(m)) if (v instanceof Texture) v.dispose()
      const uniforms = (m as ShaderMaterial).uniforms
      if (uniforms)
        for (const u of Object.values(uniforms)) if (u.value instanceof Texture) u.value.dispose()
      m.dispose()
    }
  })
}

/** 0 before `a`, 1 after `b`, smooth between. */
export function ease(t: number, a: number, b: number): number {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)))
  return x * x * (3 - 2 * x)
}

/**
 * A colour for a hand-written shader. Those write `gl_FragColor` straight to
 * the screen, with no conversion from three's linear working space, so a hex
 * value has to arrive as the sRGB numbers it was written in or every colour
 * comes out darker and more saturated - gold turns orange.
 */
export function shaderColor(hex: string | Color): Color {
  return new Color(hex).convertLinearToSRGB()
}

/** A spectrum colour by index, falling back when the palette has none. */
export function spectrumAt(spectrum: readonly string[], i: number, fallback: string): Color {
  return new Color(spectrum.length > 0 ? spectrum[i % spectrum.length] : fallback)
}
