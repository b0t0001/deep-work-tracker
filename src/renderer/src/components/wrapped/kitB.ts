/**
 * What the skyline, dial, hourglass and dominoes share: the house camera and
 * haze from `look.ts`, keeping the hero clear of the slide's text, the idle
 * drift, colour conversion for shaders, and disposal. Not a scene itself, so
 * it lives beside `scenes/` rather than in it.
 */
import {
  BackSide,
  BufferGeometry,
  Color,
  Material,
  Mesh,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Texture,
  Vector3,
  type Object3D
} from 'three'
import { DRIFT, FOG, HAZE, LENS } from './look'
import type { SceneContext } from './scene'

/** A colour as linear RGB, for a shader uniform. */
export function lin(hex: string): Vector3 {
  const c = new Color(hex)
  return new Vector3(c.r, c.g, c.b)
}

/** The haze fog every shader here ends with: `uHaze`, `uFog` (near, far). */
export const FOG_GLSL = /* glsl */ `
uniform vec3 uHaze;
uniform vec2 uFog;
vec3 haze(vec3 c, float depth) {
  return mix(c, uHaze, smoothstep(uFog.x, uFog.y, depth));
}
`

/** Fog uniforms for a scene whose depth (camera to the far edge) is `depth`. */
export function fogUniforms(depth: number): Record<string, { value: unknown }> {
  return {
    uHaze: { value: lin(HAZE) },
    uFog: { value: [FOG.near * depth, FOG.far * depth] }
  }
}

export interface Stage {
  scene: Scene
  camera: PerspectiveCamera
  /** Where on screen (fractions) the hero should sit, clear of the text. */
  aim: { x: number; y: number }
  resize(width: number, height: number): void
}

/**
 * The scene, the house lens, and a view offset that puts the camera's look-at
 * point at `aim` rather than dead centre, on whichever side the text leaves
 * free.
 */
export function stage(ctx: SceneContext): Stage {
  const scene = new Scene()
  scene.background = new Color(HAZE)
  const camera = new PerspectiveCamera(LENS.fov, ctx.width / ctx.height, LENS.near, LENS.far)
  // The hero goes to the side the text leaves free: across from a text column,
  // or below / above a text band that spans the width.
  const { left, right, top, bottom } = ctx.textBox
  const cx = (left + right) / 2
  const cy = (top + bottom) / 2
  const aim = { x: 0.5, y: 0.5 }
  if (right - left < 0.7 && cx < 0.45) aim.x = 0.7
  else if (right - left < 0.7 && cx > 0.55) aim.x = 0.3
  else aim.y = cy < 0.5 ? 0.66 : 0.34
  const s: Stage = {
    scene,
    camera,
    aim,
    resize(width, height) {
      camera.aspect = width / height
      // Shifting the view window by (0.5 - aim) moves the centre to `aim`.
      camera.setViewOffset(
        width,
        height,
        (0.5 - aim.x) * width,
        (0.5 - aim.y) * height,
        width,
        height
      )
      camera.updateProjectionMatrix()
    }
  }
  s.resize(ctx.width, ctx.height)
  return s
}

/** The house idle drift at `t` ms: an orbit angle and a vertical bob (fraction). */
export function drift(t: number): { orbit: number; bob: number } {
  const s = t / 1000
  return { orbit: DRIFT.orbit * s, bob: DRIFT.bob * Math.sin(s * 0.6) }
}

export const smooth = (x: number): number => {
  const k = Math.min(1, Math.max(0, x))
  return k * k * (3 - 2 * k)
}

/** Free every geometry, material and texture under `root`. */
export function disposeAll(root: Object3D): void {
  const textures = new Set<Texture>()
  root.traverse((o) => {
    const m = o as Mesh
    if (m.geometry instanceof BufferGeometry) m.geometry.dispose()
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : []
    for (const mat of mats as Material[]) {
      for (const v of Object.values(mat)) if (v instanceof Texture) textures.add(v)
      const uniforms = (mat as { uniforms?: Record<string, { value: unknown }> }).uniforms
      if (uniforms)
        for (const u of Object.values(uniforms))
          if (u.value instanceof Texture) textures.add(u.value)
      mat.dispose()
    }
    const inst = o as { dispose?: () => void; isInstancedMesh?: boolean }
    if (inst.isInstancedMesh) inst.dispose?.()
  })
  for (const t of textures) t.dispose()
  root.clear()
}

/**
 * A dome of `HAZE` with a faint band of `horizon` round its equator, so the
 * ground has somewhere to end that is not a hard line against black.
 */
export function skyDome(radius: number, horizon: Vector3): Mesh {
  const mat = new ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uHaze;
      uniform vec3 uHorizon;
      varying vec3 vDir;
      void main() {
        gl_FragColor = vec4(mix(uHaze, uHorizon, exp(-abs(vDir.y) * 7.0)), 1.0);
        #include <colorspace_fragment>
      }
    `,
    uniforms: { uHaze: { value: lin(HAZE) }, uHorizon: { value: horizon } },
    side: BackSide,
    depthWrite: false
  })
  return new Mesh(new SphereGeometry(radius, 32, 16), mat)
}
