/**
 * The house camera, as the D scenes (`equivalent`, `vslast`, `closing`) use
 * it: `LENS`, the subject framed in the space the slide's text leaves free,
 * and `DRIFT` once any intro is over. Not a scene: it lives beside `scenes/`
 * so `loadScene` never mistakes it for one.
 */
import { PerspectiveCamera, Vector3 } from 'three'
import { DRIFT, LENS } from './look'
import type { SceneContext } from './scene'

type Box = SceneContext['textBox']

/**
 * The centre of the largest strip of the frame the text does not cover, as
 * fractions (y down), held inside the middle half so a thin strip does not
 * push the subject into a corner.
 */
export function freeCentre(box: Box): { x: number; y: number } {
  const strips = [
    { area: box.left, x: box.left / 2, y: 0.5 },
    { area: 1 - box.right, x: (1 + box.right) / 2, y: 0.5 },
    { area: box.top, x: 0.5, y: box.top / 2 },
    { area: 1 - box.bottom, x: 0.5, y: (1 + box.bottom) / 2 }
  ]
  const best = strips.reduce((a, b) => (b.area > a.area ? b : a))
  const clamp = (v: number): number => Math.min(0.75, Math.max(0.25, v))
  return { x: clamp(best.x), y: clamp(best.y) }
}

export function houseCamera(): PerspectiveCamera {
  return new PerspectiveCamera(LENS.fov, 1, LENS.near, LENS.far)
}

/**
 * Size the camera and shift its projection so whatever it looks at lands on
 * `centre` rather than the middle of the frame. A view offset moves the
 * picture without turning the camera, so perspective stays as composed.
 */
export function frameAt(
  camera: PerspectiveCamera,
  width: number,
  height: number,
  centre: { x: number; y: number }
): void {
  camera.aspect = width / height
  camera.setViewOffset(
    width,
    height,
    (0.5 - centre.x) * width,
    (0.5 - centre.y) * height,
    width,
    height
  )
  camera.updateProjectionMatrix()
}

const up = new Vector3(0, 1, 0)
const offset = new Vector3()

/**
 * Place the camera at `eye` orbited round `target` by `DRIFT` for `seconds`
 * of idle, with its slow bob, looking at `target`.
 */
export function drift(
  camera: PerspectiveCamera,
  eye: Vector3,
  target: Vector3,
  seconds: number
): void {
  offset
    .copy(eye)
    .sub(target)
    .applyAxisAngle(up, Math.sin(seconds * 0.1) * DRIFT.orbit * 10)
  const reach = offset.length()
  camera.position.copy(target).add(offset)
  camera.position.y += Math.sin(seconds * 0.6) * DRIFT.bob * reach
  camera.lookAt(target)
}

export const easeInOut = (x: number): number => {
  const c = Math.min(1, Math.max(0, x))
  return c * c * (3 - 2 * c)
}
