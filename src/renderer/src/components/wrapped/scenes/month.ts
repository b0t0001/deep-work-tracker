/**
 * `month`: the twelve months as the Aztec Sun Stone, grinding round and
 * locking with the biggest one at the top.
 *
 * The slide's figures are the twelve monthly bars it already carried, read
 * from `slide.chart` rather than recomputed, so the carving and the headline
 * cannot disagree. A month's hours set how far its segment stands proud of
 * the face and how warm its stone is; the biggest is the one gold segment,
 * which is the house rule's single thread.
 *
 * **The lock is the whole point of the intro.** The disc arrives spinning and
 * decelerates onto the peak segment at twelve o'clock, so the answer is not
 * announced - it is arrived at, and the headline lands on the beat the stone
 * stops. A chart cannot do that; this is the reason the slide has a scene.
 *
 * Lit rather than unlit, which is the one place this scene costs more than
 * its neighbours: carved stone is read entirely from how light falls across
 * its facets, so an emissive mesh would be a flat cog. One directional light
 * and an ambient, with `MeshLambertMaterial` - no PBR, no shadow map, no
 * environment.
 */
import {
  AmbientLight,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PerspectiveCamera,
  Scene,
  TorusGeometry
} from 'three'
import { DRIFT, HAZE, HERO_GOLD, LENS } from '../look'
import type { SceneContext, WrappedScene } from '../scene'

const INTRO_MS = 2600
/**
 * How long the slide's **text** waits, which is not how long the flight takes.
 *
 * The stone turns for `INTRO_MS`, and holding the headline for all of it left
 * the slide wordless for two and a half seconds - long enough to read as a
 * slide that failed to load rather than as a shot. The text arrives while the
 * stone is still coming round, which is how a title sequence does it: the
 * movement is the entrance, not a curtain in front of one.
 */
const TEXT_MS = 900
/** The face's radius in world units; everything else is a fraction of it. */
const R = 10
/** How far the biggest month's segment stands proud of the face. */
const RELIEF = 3.6
/** The stone's own thickness, under the relief. */
const SLAB = 1.1
/** The central boss, where the sun's face is carved. */
const BOSS = 0.3
/** A hair of empty between segments, so twelve wedges read as twelve. */
const KERF = 0.014
/** Full turns before it settles. */
const TURNS = 3

/** Ease out with a little weight at the end, so the stone settles rather than glides. */
function settle(t: number): number {
  const x = Math.min(1, Math.max(0, t))
  return 1 - Math.pow(1 - x, 3.4)
}

export default function month({
  renderer,
  width,
  height,
  slide,
  palette
}: SceneContext): WrappedScene {
  const chart = slide.chart
  const bars = chart !== undefined && chart.kind === 'bars' ? chart.bars : []
  const segments = Math.max(1, bars.length)
  const peak = Math.max(0.0001, ...bars.map((b) => b.value), 0.0001)
  const heroAt = bars.findIndex((b) => b.peak === true)

  const scene = new Scene()
  scene.background = new Color(HAZE)
  const camera = new PerspectiveCamera(LENS.fov, width / height, LENS.near, LENS.far)

  /*
   * **The stone lies flat and the camera is what looks at it from above.** The
   * first version tilted the disc instead, which put its carved face away from
   * the camera - a lit scene photographs as a black crescent when the light
   * and the eye are on opposite sides of the thing being lit, and that reads
   * as a geometry bug rather than as a camera one.
   *
   * It is seen at a slant, so it fits by its own silhouette: as wide as the
   * face, as tall as the face foreshortened plus the relief standing up.
   * Fitting the radius alone - treating it as a sphere - would hold it a third
   * further away than it needs.
   */
  const ELEVATION = 0.5
  const seen = Math.max(R, R * Math.sin(ELEVATION) + (SLAB + RELIEF) * Math.cos(ELEVATION))
  const fit = (seen * 1.08) / Math.sin(((LENS.fov * Math.PI) / 180 / 2) * 0.92)
  /* Right of centre: `textBox` gives the type the left two thirds. */
  const aimX = -R * 0.55

  /* Stone, warming with the month's hours. Kept well off gold's hue: with a
     warm key light and a warm ramp the whole face read as one orange disc and
     the hero segment stopped being the one bright thing on it. */
  const stone = new Color('#56525c')
  const hot = new Color('#a07c64')
  const tone = new Color()
  const meshes: Mesh[] = []
  const geometries: CylinderGeometry[] = []
  const materials: Array<MeshLambertMaterial | MeshBasicMaterial> = []

  const step = (Math.PI * 2) / segments
  bars.forEach((bar, i) => {
    const share = bar.value / peak
    /*
     * Segment zero points up and they run clockwise, which is how a calendar
     * carved in a circle is read; three.js measures theta anticlockwise from
     * +x, hence the negation and the quarter turn.
     */
    const start = Math.PI / 2 - (i + 1) * step + KERF / 2
    const height = SLAB + RELIEF * share
    const geometry = new CylinderGeometry(
      R,
      R,
      height,
      Math.max(6, Math.round(72 / segments)),
      1,
      false,
      start,
      step - KERF
    )
    // Built about its middle; drop it so every segment shares one back face.
    geometry.translate(0, height / 2 - SLAB, 0)
    const hero = i === heroAt
    const material = hero
      ? new MeshLambertMaterial({
          color: new Color(HERO_GOLD),
          emissive: new Color(HERO_GOLD).multiplyScalar(0.22)
        })
      : new MeshLambertMaterial({
          color: tone
            .copy(stone)
            .lerp(hot, share * 0.85)
            .clone()
        })
    const mesh = new Mesh(geometry, material)
    meshes.push(mesh)
    geometries.push(geometry)
    materials.push(material)
  })

  /* The boss: the face at the centre of the stone, standing a little proud of
     the lowest month so the carving has a middle to turn about. */
  const bossGeometry = new CylinderGeometry(R * BOSS, R * BOSS * 1.08, SLAB + RELIEF * 0.38, 40)
  bossGeometry.translate(0, (SLAB + RELIEF * 0.38) / 2 - SLAB, 0)
  const bossMaterial = new MeshLambertMaterial({ color: new Color('#6e6459') })
  const boss = new Mesh(bossGeometry, bossMaterial)

  /* Two carved bands, which is what makes the face read as stone rather than
     as a gear: a disc cut into twelve equal parts is a cog without them. */
  const bands: Mesh[] = []
  const bandGeometries: TorusGeometry[] = []
  const bandMaterial = new MeshLambertMaterial({ color: new Color('#6b6158') })
  for (const at of [0.48, 0.78]) {
    const g = new TorusGeometry(R * at, R * 0.012, 6, 96)
    const m = new Mesh(g, bandMaterial)
    m.rotation.x = Math.PI / 2
    m.position.y = 0.02
    bands.push(m)
    bandGeometries.push(g)
  }

  /* One turning group, so the lock is one rotation rather than twelve. */
  const disc = new Group()
  meshes.forEach((m) => disc.add(m))
  disc.add(boss)
  bands.forEach((b) => disc.add(b))
  scene.add(disc)

  /* Raking light from the upper left, which is where carving reads: straight
     on, every facet returns the same value and the relief disappears. */
  const key = new DirectionalLight(0xfff6ec, 3.2)
  key.position.set(-1.2, 1.1, 0.8)
  scene.add(key)
  /* A cold rim from behind, so the segments' far edges separate from the
     ground instead of dissolving into it. */
  const rim = new DirectionalLight(new Color(palette.spectrum[1] ?? '#19d3ff'), 1.1)
  rim.position.set(1.4, 0.5, -1)
  scene.add(rim)
  scene.add(new AmbientLight(0xffffff, 0.8))

  /*
   * Where the stone stops: the peak segment at twelve o'clock.
   *
   * Worked out rather than nudged. A cylinder's theta runs from +z toward +x,
   * so segment `i`'s centre sits at `pi/2 - (i + 0.5) * step`, and a positive
   * `rotation.y` adds to theta; twelve o'clock on screen is -z, which is theta
   * `pi`. Hence the half turn. Nudging a constant until it looked right would
   * have been right for January and wrong for every other year.
   */
  const lockAt = heroAt >= 0 ? Math.PI / 2 + (heroAt + 0.5) * step : 0

  let skipped = false

  const place = (progress: number, t: number): void => {
    const p = settle(progress)
    const target = lockAt
    disc.rotation.y = target + (1 - p) * Math.PI * 2 * TURNS
    if (progress >= 1) {
      // Once settled it only breathes, so the answer stays where it stopped.
      disc.rotation.y = lockAt + Math.sin(Math.max(0, t - INTRO_MS) * 0.0004) * DRIFT.orbit
    }
    camera.position.set(aimX, fit * Math.sin(ELEVATION), fit * Math.cos(ELEVATION))
    camera.lookAt(aimX, 0, 0)
  }

  const render = (): void => renderer.render(scene, camera)

  return {
    introMs: TEXT_MS,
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
    },
    dispose(): void {
      geometries.forEach((g) => g.dispose())
      materials.forEach((m) => m.dispose())
      bandGeometries.forEach((g) => g.dispose())
      bandMaterial.dispose()
      bossGeometry.dispose()
      bossMaterial.dispose()
    }
  }
}
