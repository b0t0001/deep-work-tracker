/**
 * `equivalent`: a night office tower whose windows light one per eight-hour
 * workday of the year, bottom floor first, so the lit block fills like a gauge
 * and the dark floors above it are the rest of the building. The last whole
 * window lit is the hero, in gold; the unfinished day after it glows only as
 * far as it got.
 *
 * Nod: Hopper's *Office at Night* - flat greens, cream-yellow window light,
 * each lit window a little office with its wall, lamp and desk. Flat colour,
 * no lighting model: Hopper painted planes, not shading.
 */
import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  Color,
  Fog,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  Vector3
} from 'three'
import { towerGrid, workdayWindows } from '@shared/wrappedScenes/equivalent'
import { HAZE, HERO_GLOW, HERO_GOLD, FOG } from '../look'
import { drift, easeInOut, frameAt, freeCentre, houseCamera } from '../houseCamera'
import type { SceneFactory } from '../scene'

const BAY = 1
const STOREY = 1.3
const FACADE = '#24412f'
const NEIGHBOUR = '#132219'
const DARK_WINDOW = new Color('#0b1610')
/** Hopper's lamplight: cream, a touch green - never gold, which is the hero's. */
const LAMP = [new Color('#fbf3b8'), new Color('#f3efa8'), new Color('#fff6c9')]
/** Total time for the windows to come on, and each window's own fade. */
const LIGHT_MS = 3200
const FADE_MS = 160

/** One office through the glass: green wall, cream light, a desk and a lamp. */
function officeTexture(): CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 32
  c.height = 40
  const g = c.getContext('2d')!
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, 32, 40)
  g.fillStyle = '#b9c9a0' // the side wall, Hopper's pale green
  g.fillRect(0, 0, 9, 40)
  g.fillStyle = '#6f7d5f' // the desk and the figure's shadow
  g.fillRect(9, 27, 23, 13)
  g.fillStyle = '#8c9874'
  g.fillRect(20, 14, 5, 13)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  return t
}

function glowTexture(): CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, 'rgba(255,255,255,0.9)')
  grad.addColorStop(0.35, 'rgba(255,255,255,0.25)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  return new CanvasTexture(c)
}

const createScene: SceneFactory = (ctx) => {
  const { full, partial } = workdayWindows(ctx.rows)
  const { bays, floors } = towerGrid(full)
  const count = bays * floors
  const towerW = bays * BAY + 0.8
  const towerH = floors * STOREY + 0.6
  const scene = new Scene()
  scene.background = new Color(HAZE)
  const fog = new Fog(HAZE, 1, 2)
  scene.fog = fog

  const towerGeo = new BoxGeometry(towerW, towerH, 7)
  const towerMat = new MeshBasicMaterial({ color: FACADE })
  const tower = new Mesh(towerGeo, towerMat)
  tower.position.set(0, towerH / 2, -3.5)
  scene.add(tower)

  // The city behind: dark slabs going into the haze, one draw call.
  const neighbourGeo = new BoxGeometry(1, 1, 1)
  const neighbourMat = new MeshBasicMaterial({ color: NEIGHBOUR })
  const slabs: Array<[number, number, number, number]> = [
    [-14, -18, 7, 0.75],
    [-6, -30, 9, 1.1],
    [12, -22, 6, 0.9],
    [21, -34, 10, 1.3],
    [-24, -36, 8, 1.0],
    [5, -46, 12, 1.45]
  ]
  const neighbours = new InstancedMesh(neighbourGeo, neighbourMat, slabs.length)
  const dummy = new Object3D()
  slabs.forEach(([x, z, w, h], i) => {
    dummy.position.set(x, (towerH * h) / 2, z)
    dummy.scale.set(w, towerH * h, w)
    dummy.updateMatrix()
    neighbours.setMatrixAt(i, dummy.matrix)
  })
  scene.add(neighbours)

  // The windows: one instanced plane each, coloured per instance.
  const office = officeTexture()
  const windowGeo = new PlaneGeometry(BAY * 0.7, STOREY * 0.66)
  const windowMat = new MeshBasicMaterial({ map: office, fog: true })
  const windows = new InstancedMesh(windowGeo, windowMat, count)
  for (let i = 0; i < count; i += 1) {
    const bay = i % bays
    const floor = Math.floor(i / bays)
    dummy.position.set((bay - (bays - 1) / 2) * BAY, 0.5 + STOREY * (floor + 0.5), 0.01)
    dummy.scale.set(1, 1, 1)
    dummy.updateMatrix()
    windows.setMatrixAt(i, dummy.matrix)
    windows.setColorAt(i, DARK_WINDOW)
  }
  scene.add(windows)

  // The hero's glow: its lamplight spilling onto the facade.
  const glowMap = glowTexture()
  const glowMat = new MeshBasicMaterial({
    map: glowMap,
    color: HERO_GOLD,
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    depthWrite: false
  })
  const glow = new Mesh(new PlaneGeometry(BAY * 4.5, BAY * 4.5), glowMat)
  const heroIndex = full - 1
  const heroPos = new Vector3()
  if (heroIndex >= 0) {
    heroPos.set(
      ((heroIndex % bays) - (bays - 1) / 2) * BAY,
      0.5 + STOREY * (Math.floor(heroIndex / bays) + 0.5),
      0.02
    )
    glow.position.copy(heroPos)
    scene.add(glow)
  }

  const heroColour = new Color(HERO_GLOW)
  const work = new Color()
  /** When window i comes on: eased, so the first and last few take their time. */
  const onAt = (i: number): number => {
    const n = Math.max(1, full)
    // Inverse of smoothstep would be exact; a sine ease is close and cheap.
    return LIGHT_MS * (0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, i / n)))
  }

  function paint(t: number): boolean {
    let busy = false
    for (let i = 0; i <= full && i < count; i += 1) {
      const level = i < full ? 1 : partial
      if (level <= 0) continue
      const k = Math.min(1, Math.max(0, (t - onAt(Math.min(i, heroIndex))) / FADE_MS))
      if (k < 1) busy = true
      const lit = i === heroIndex ? heroColour : LAMP[(i * 7) % LAMP.length]
      work.copy(DARK_WINDOW).lerp(lit, k * level)
      windows.setColorAt(i, work)
    }
    if (windows.instanceColor) windows.instanceColor.needsUpdate = true
    glowMat.opacity = 0.9 * Math.min(1, Math.max(0, (t - onAt(heroIndex)) / 600))
    return busy || glowMat.opacity < 0.9
  }

  const camera = houseCamera()
  // Hopper looks across and a little up at the window, from the street.
  const target = new Vector3()
  const eye = new Vector3()
  let width = ctx.width
  let height = ctx.height
  const fitDistance = (): number => {
    const vertical = (towerH * 0.62) / Math.tan(((camera.fov / 2) * Math.PI) / 180)
    return Math.max(
      vertical,
      (towerW * 1.4) / Math.tan(((camera.fov / 2) * Math.PI) / 180) / camera.aspect
    )
  }
  function resize(w: number, h: number): void {
    width = w
    height = h
    frameAt(camera, width, height, freeCentre(ctx.textBox))
    // Fog measured from the camera, so the tower stays clear and the city
    // behind it goes into the haze whatever the tower's size.
    const depth = fitDistance() * 2.4
    fog.near = depth * FOG.near
    fog.far = depth * FOG.far
  }
  resize(width, height)

  /** The camera rises with the lit floors and settles on the hero's floor. */
  function pose(progress: number): void {
    const d = fitDistance()
    const settleY = Math.min(towerH * 0.55, Math.max(towerH * 0.4, heroPos.y))
    target.set(0, towerH * 0.3 * (1 - progress) + settleY * progress, 0)
    eye.set(d * 0.34, target.y - towerH * 0.12 + 1.5, d * 0.95)
  }

  let skipped = false
  let settledAt = -1
  let lastBusy = true

  return {
    introMs: 0,
    frame(t) {
      const time = skipped ? t + LIGHT_MS + 1000 : t
      if (lastBusy) lastBusy = paint(time)
      const p = easeInOut(time / (LIGHT_MS + 600))
      pose(p)
      if (p >= 1 && settledAt < 0) settledAt = time
      drift(camera, eye, target, settledAt < 0 ? 0 : (time - settledAt) / 1000)
      ctx.renderer.render(scene, camera)
    },
    still() {
      paint(Number.POSITIVE_INFINITY)
      pose(1)
      camera.position.copy(eye)
      camera.lookAt(target)
      ctx.renderer.render(scene, camera)
    },
    resize,
    skipIntro() {
      skipped = true
    },
    dispose() {
      for (const o of [towerGeo, neighbourGeo, windowGeo, glow.geometry]) o.dispose()
      for (const m of [towerMat, neighbourMat, windowMat, glowMat]) m.dispose()
      office.dispose()
      glowMap.dispose()
      windows.dispose()
      neighbours.dispose()
    }
  }
}

export default createScene
