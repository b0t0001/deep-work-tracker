/**
 * `newprojects`: a drone flight over the year's projects as a field of tiles.
 *
 * The user's own idea, and the reason this slide has a scene at all: *"it's
 * kinda like a drone flyby and the 'heatmap' becomes this grid that it flies
 * over, and then only then does the number pop up"*. So the slide opens on the
 * grid from a few feet above it, the camera climbs and pulls back over about
 * two seconds, and the headline arrives only once the whole field is in view -
 * `introMs` is what holds it.
 *
 * **The grid is the slide's own chart, in three dimensions.** It reads
 * `slide.chart`, the same rows and cells the flat heatmap was drawn from, so
 * the scene cannot disagree with the figures beside it and there is no second
 * query to keep in step. A row is a project, a column a month, and a tile's
 * height and brightness are that month's hours.
 *
 * The one gold tile is the busiest month of the busiest project - the thing
 * the headline is about - and nothing else in the scene uses gold, which is
 * the house rule.
 *
 * Cheap on purpose, because the panel's budget is the one to beat: one
 * `InstancedMesh` for every tile (a single draw call), `MeshBasicMaterial`
 * rather than a lit one, so there are no lights to shade against, and fog
 * doing the depth. Nothing is rebuilt per frame; the camera is the only thing
 * that moves.
 */
import {
  BoxGeometry,
  Color,
  Fog,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  Scene,
  Vector3
} from 'three'
import { DRIFT, FOG, HAZE, HERO_GOLD, LENS } from '../look'
import type { SceneContext, WrappedScene } from '../scene'

/** One tile per month per project, in world units. */
const TILE = 2
const GAP = 0.55
/** The tallest a tile stands, for the busiest month in the year. */
const RISE = 4.2
/** A month with no work is a plate on the floor, not a gap: the grid reads. */
const FLOOR = 0.12

const INTRO_MS = 2200

/** Smoothstep, so the flight eases out of its start and into its end. */
function ease(t: number): number {
  const x = Math.min(1, Math.max(0, t))
  return x * x * (3 - 2 * x)
}

export default function newProjects({
  renderer,
  width,
  height,
  slide,
  palette
}: SceneContext): WrappedScene {
  const chart = slide.chart
  const rows = chart !== undefined && chart.kind === 'grid' ? chart.rows : []
  const columns = chart !== undefined && chart.kind === 'grid' ? chart.columns.length : 12

  const scene = new Scene()
  /* One fog, mutated per frame. A new one each frame is an allocation and a
     material recompile flag on every tick. */
  const fog = new Fog(new Color(HAZE), 1, 2)
  scene.fog = fog
  const camera = new PerspectiveCamera(LENS.fov, width / height, LENS.near, LENS.far)

  const spanX = columns * (TILE + GAP)
  const spanZ = Math.max(1, rows.length) * (TILE + GAP)
  /*
   * Where the camera settles: far enough back that the whole field is in frame
   * and high enough to read it as a map, tipped so the tall tiles still have a
   * profile. Derived from the field's own size rather than typed, because the
   * number of projects changes with the year.
   */
  /* Looking down at about fifty degrees: enough to read the grid as a map,
     shallow enough that the tall tiles keep a profile. */
  const ELEVATION = { y: 0.77, z: 0.64 }
  /*
   * **The rest distance is measured, not computed from a radius.**
   *
   * A bounding sphere is the obvious way and it is badly wrong here: the field
   * is a flat plate seen at a slant, so its diagonal is half again what it
   * actually covers on screen, and fitting the sphere drew it at 45% of the
   * height it had room for. Angling the camera also means the projected shape
   * is not centred, so there is no formula to invert.
   *
   * So the corners are projected and the distance adjusted until they sit
   * inside the frame - six passes, which converges because each pass
   * overshoots by less than the last. Re-run on resize, since the aspect is
   * half the answer.
   */
  const corners: Array<[number, number, number]> = []
  for (const x of [-spanX / 2, spanX / 2])
    for (const z of [-spanZ / 2, spanZ / 2]) for (const y of [0, RISE]) corners.push([x, y, z])
  const probe = new Vector3()

  function fitDistance(): number {
    let distance = Math.hypot(spanX, spanZ)
    for (let pass = 0; pass < 6; pass += 1) {
      camera.position.set(0, distance * ELEVATION.y, distance * ELEVATION.z)
      camera.lookAt(aimAt, 0, 0)
      camera.updateMatrixWorld()
      camera.updateProjectionMatrix()
      let worst = 0
      for (const [x, y, z] of corners) {
        probe.set(x, y, z).project(camera)
        worst = Math.max(worst, Math.abs(probe.x) / 0.97, Math.abs(probe.y) / 0.93)
      }
      distance *= worst
    }
    return distance
  }

  const restAt = { x: 0, y: 0, z: 0 }
  function refit(): void {
    const fit = fitDistance()
    restAt.y = fit * ELEVATION.y
    restAt.z = fit * ELEVATION.z
  }
  /*
   * The field sits right of centre, because the headline sits left: `textBox`
   * says the type owns the left two thirds of the middle band. Done by aiming
   * the camera left of the field rather than by moving the field, so the idle
   * orbit still turns about the field's own centre.
   */
  const aimAt = -spanX * 0.22
  refit()

  const peak = Math.max(
    0.0001,
    ...rows.flatMap((r) => r.cells),
    0.0001 // a year with an empty grid still needs a divisor
  )
  /* The hero: the busiest month of the busiest project. `rows` is already in
     hours order, so the first row's biggest cell is it. */
  let heroRow = -1
  let heroCell = -1
  if (rows.length > 0) {
    heroRow = 0
    heroCell = rows[0].cells.reduce((best, v, i) => (v > rows[0].cells[best] ? i : best), 0)
  }

  const geometry = new BoxGeometry(TILE, 1, TILE)
  // The box is built standing on the origin, so scaling its height grows it
  // upward out of the floor rather than through it.
  geometry.translate(0, 0.5, 0)
  /*
   * **No `vertexColors`.** `setColorAt` puts an `instanceColor` attribute on the
   * mesh and three.js multiplies the material's colour by it; `vertexColors`
   * instead asks for a `color` attribute on the *geometry*, which a `BoxGeometry`
   * has none of - so the shader reads nothing and every tile renders black.
   * That failure looks exactly like a camera pointing the wrong way.
   */
  const material = new MeshBasicMaterial({ color: 0xffffff, fog: true })
  const count = Math.max(1, rows.length * columns)
  const tiles = new InstancedMesh(geometry, material, count)
  const dummy = new Object3D()
  const tint = new Color()
  const gold = new Color(HERO_GOLD)
  const spectrum = Object.values(palette.hues).map((hex) => new Color(hex))

  let i = 0
  rows.forEach((projectRow, r) => {
    for (let c = 0; c < columns; c += 1) {
      const value = projectRow.cells[c] ?? 0
      const share = value / peak
      dummy.position.set(
        (c - (columns - 1) / 2) * (TILE + GAP),
        0,
        (r - (rows.length - 1) / 2) * (TILE + GAP)
      )
      dummy.scale.set(1, FLOOR + share * RISE, 1)
      dummy.updateMatrix()
      tiles.setMatrixAt(i, dummy.matrix)
      /*
       * A project keeps one hue down its whole row, out of the spectrum, so the
       * field reads as rows of projects rather than as a wash; a month's hours
       * show as how bright that hue is. An empty month is nearly black, which
       * is what makes a busy stretch legible from the air.
       */
      if (r === heroRow && c === heroCell) tint.copy(gold)
      else
        tint.copy(spectrum[r % spectrum.length]).multiplyScalar(0.28 + 0.72 * Math.pow(share, 0.5))
      tiles.setColorAt(i, tint)
      i += 1
    }
  })
  tiles.instanceMatrix.needsUpdate = true
  if (tiles.instanceColor !== null) tiles.instanceColor.needsUpdate = true
  scene.add(tiles)

  let skipped = false

  const place = (progress: number, t: number): void => {
    const p = ease(progress)
    /*
     * The flight: in low over the near corner and travelling along the rows,
     * climbing and pulling back as it goes. Diagonal rather than straight on,
     * because a camera square to a grid reads as a diagram; off the corner it
     * reads as a place.
     */
    const startAt = { x: -spanX * 0.42, y: TILE * 1.5, z: spanZ * 0.52 }
    camera.position.set(
      startAt.x + (restAt.x - startAt.x) * p,
      startAt.y + (restAt.y - startAt.y) * p,
      startAt.z + (restAt.z - startAt.z) * p
    )
    /* Once it has arrived, the shared idle drift takes over, so the scene
       breathes rather than freezing the moment the headline lands. */
    if (progress >= 1) {
      const angle = Math.max(0, t - INTRO_MS) * 0.001 * DRIFT.orbit
      const radius = Math.hypot(restAt.x, restAt.z)
      camera.position.x = Math.sin(angle) * radius
      camera.position.z = Math.cos(angle) * radius
      camera.position.y = restAt.y + Math.sin(angle * 2.3) * restAt.y * DRIFT.bob
    }
    camera.lookAt(aimAt, 0, 0)
    /*
     * Fog measured from the camera's own distance, so it reads the same at any
     * field size. `FOG.near` alone put the near rows into haze - the field is
     * as deep as the camera is far - so the near plane starts past the front
     * row and the far plane sits beyond the back one.
     */
    const depth = camera.position.length() + spanZ
    fog.near = depth * (FOG.near + 0.25)
    fog.far = depth * (FOG.far + 0.45)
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
      refit()
    },
    dispose(): void {
      geometry.dispose()
      material.dispose()
      tiles.dispose()
    }
  }
}
