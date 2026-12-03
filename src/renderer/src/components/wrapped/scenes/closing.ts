/**
 * `closing`: back to the constellation, and out. The story ends where it
 * began, on the same geometry as the Analytics panel (`buildConstellation`,
 * the disc), but only this year's sessions, and starting close on the last
 * session of the year - in gold - before pulling out in steps of ten until the
 * whole year is one galaxy turning in the dark.
 *
 * Nod: the Eameses' *Powers of Ten*. Each step holds, labelled with its scale
 * in the corner, then the camera pulls out tenfold while the frame it left
 * shrinks to a square in the middle. The galaxy's radius is hours worked, so
 * a frame's height is a span of hours and the labels are true: `10²` is a
 * hundred hours of the year across.
 *
 * The camera never moves: the galaxy is scaled instead. A thousandfold dolly
 * would fall outside `LENS`'s clipping range at one end or the other, and a
 * scaled scene projects exactly as a moved camera does.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CustomBlending,
  Group,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  OneFactor,
  OneMinusSrcColorFactor,
  OrthographicCamera,
  PlaneGeometry,
  Points,
  PointsMaterial,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  Vector3,
  Vector4
} from 'three'
import {
  CORE,
  RADIUS,
  armColours,
  buildConstellation,
  colourRanks,
  hash01,
  hexToHsl,
  hslToHex,
  starRows
} from '@shared/constellation'
import { powerLabel, tenSteps } from '@shared/wrappedScenes/closing'
import { DRIFT, HAZE, HERO_GLOW } from '../look'
import { easeInOut, frameAt, freeCentre, houseCamera } from '../houseCamera'
import type { SceneFactory } from '../scene'

const DISTANCE = 30
const TILT = 0.95 // radians below the horizon: the disc seen from well above
const HOLD_MS = 900
const ZOOM_MS = 1300
const FLATTEN = 0.18
const MIST = 4
const SPIRAL = 1.5
const DUST = 700

const VERT = `
attribute vec3 color;
attribute float size;
attribute float bright;
uniform float uPixelRatio;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = color;
  vAlpha = 0.45 + 0.55 * bright;
  gl_PointSize = size * uPixelRatio;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`
const FRAG = `
uniform vec4 uText;
uniform vec4 uLabel;
uniform float uFeather;
varying vec3 vColor;
varying float vAlpha;
// 0 inside a screen rectangle (x0, y0, x1, y1 in device pixels), rising to 1
// a feather's width outside it.
float clear(vec4 r) {
  vec2 p = gl_FragCoord.xy;
  vec2 d = max(max(r.xy - p, p - r.zw), 0.0);
  return smoothstep(0.0, uFeather, length(d));
}
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float d = dot(p, p);
  if (d > 1.0) discard;
  float core = exp(-d * 30.0);
  float body = exp(-d * 9.0) * 0.55;
  float halo = exp(-d * 2.6) * 0.16 * (1.0 - d);
  // Stars passing behind the slide's text or the scale label sink to a
  // glimmer, so both hold their contrast while the galaxy sweeps past.
  float a = (core + body + halo) * vAlpha * mix(0.12, 1.0, min(clear(uText), clear(uLabel)));
  vec3 c = mix(vColor * 1.1, vec3(1.0), clamp(core * 0.45, 0.0, 1.0));
  gl_FragColor = vec4(c * a, a);
}
`

/** Gold belongs to the hero: an arm whose hue lands near it is turned off it. */
function offGold(hex: string): string {
  const { h, s, l } = hexToHsl(hex)
  if (h < 28 || h > 60) return hex
  return hslToHex(h < 44 ? 22 : 66, s, l)
}

function fontFamily(): string {
  return getComputedStyle(document.body).fontFamily || 'sans-serif'
}

const createScene: SceneFactory = (ctx) => {
  const stars = starRows(ctx.rows, [])
  const cloud = buildConstellation(stars, stars, 'cylinder')
  const accent = ctx.palette.spectrum[0] ?? '#5eead4'
  const colours = armColours(cloud.wedges, accent, colourRanks(stars)).map(offGold)
  const n = cloud.stars.length

  // The hero: the year's last session, where the pull-out starts.
  const heroIndex = n - 1
  /*
   * A star per session, then MIST faint motes round each one. The motes
   * carry no data - they are what turns a few hundred points into arms of
   * light - and they are drawn small and dim enough never to be counted as
   * sessions. The extra SPIRAL on top of the panel's own twist is looks too:
   * one year has a fraction of the panel's radius to wind through.
   */
  const total = n * (1 + MIST)
  const pos = new Float32Array(total * 3)
  const col = new Float32Array(total * 3)
  const size = new Float32Array(total)
  const bright = new Float32Array(total)
  const c = new Color()
  const at = (x: number, z: number, radial: number): [number, number] => {
    const a = Math.atan2(z, x) + SPIRAL * radial
    const r = Math.hypot(x, z)
    return [Math.cos(a) * r, Math.sin(a) * r]
  }
  cloud.stars.forEach((s, i) => {
    // Flattened to a disc: from this far out a galaxy is thin, and the panel's
    // height scale would read as scatter rather than as session length.
    const [x, z] = at(s.x, s.z, s.radial)
    pos.set([x, s.y * FLATTEN, z], i * 3)
    c.set(i === heroIndex ? HERO_GLOW : colours[s.wedge])
    col.set([c.r, c.g, c.b], i * 3)
    size[i] = i === heroIndex ? 34 : 9 + 13 * (s.output ?? 0.3)
    bright[i] = i === heroIndex ? 1.4 : s.recency
    if (i === heroIndex) return
    for (let k = 0; k < MIST; k += 1) {
      const j = n + i * MIST + k
      const da = (hash01(i, 20 + k) - 0.5) * 0.22
      const dr = (hash01(i, 40 + k) - 0.5) * 0.5
      const r = Math.hypot(s.x, s.z) + dr
      const a = Math.atan2(s.z, s.x) + da
      const [mx, mz] = at(Math.cos(a) * r, Math.sin(a) * r, s.radial)
      pos.set([mx, (hash01(i, 60 + k) - 0.5) * 0.12, mz], j * 3)
      col.set([c.r, c.g, c.b], j * 3)
      size[j] = 4
      bright[j] = -0.25
    }
  })
  const starGeo = new BufferGeometry()
  starGeo.setAttribute('position', new BufferAttribute(pos, 3))
  starGeo.setAttribute('color', new BufferAttribute(col, 3))
  starGeo.setAttribute('size', new BufferAttribute(size, 1))
  starGeo.setAttribute('bright', new BufferAttribute(bright, 1))
  const starMat = new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uPixelRatio: { value: ctx.renderer.getPixelRatio() },
      uText: { value: new Vector4() },
      uLabel: { value: new Vector4() },
      uFeather: { value: 60 }
    },
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcColorFactor
  })

  const linkPos = new Float32Array(cloud.links.length * 6)
  cloud.links.forEach((l, i) =>
    linkPos.set(
      [...pos.subarray(l.a * 3, l.a * 3 + 3), ...pos.subarray(l.b * 3, l.b * 3 + 3)],
      i * 6
    )
  )
  const linkGeo = new BufferGeometry()
  linkGeo.setAttribute('position', new BufferAttribute(linkPos, 3))
  const linkMat = new LineBasicMaterial({
    color: '#9aa3b5',
    transparent: true,
    opacity: 0.07,
    depthWrite: false
  })

  const galaxy = new Group()
  galaxy.add(new LineSegments(linkGeo, linkMat))
  galaxy.add(new Points(starGeo, starMat))
  // Far dust on a shell behind everything, fixed: the sky the galaxy turns against.
  const dustPos = new Float32Array(DUST * 3)
  for (let i = 0; i < DUST; i += 1) {
    const u = hash01(i, 11) * 2 - 1
    const a = hash01(i, 12) * Math.PI * 2
    const r = Math.sqrt(1 - u * u) * 180
    dustPos.set([Math.cos(a) * r, u * 180, Math.sin(a) * r], i * 3)
  }
  const dustGeo = new BufferGeometry()
  dustGeo.setAttribute('position', new BufferAttribute(dustPos, 3))
  const dustMat = new PointsMaterial({
    color: '#8d95a8',
    size: 1.4,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.45,
    depthWrite: false
  })
  const scene = new Scene()
  scene.background = new Color(HAZE)
  scene.add(new Points(dustGeo, dustMat))
  scene.add(galaxy)

  const camera = houseCamera()
  camera.position.set(0, Math.sin(TILT) * DISTANCE, Math.cos(TILT) * DISTANCE)
  camera.lookAt(0, 0, 0)
  const centre = freeCentre(ctx.textBox)

  // Hours per unscaled world unit along the radius.
  const hoursPerUnit = cloud.totalHours / (RADIUS * (1 - CORE))
  const frameHeight = (): number => 2 * DISTANCE * Math.tan(((camera.fov / 2) * Math.PI) / 180)
  /** The galaxy's scale at which the frame's height spans `hours`. */
  const scaleFor = (hours: number): number => (frameHeight() * hoursPerUnit) / hours
  // The whole year fits round the point it is centred on, clear of the text.
  const room = {
    x: 2 * Math.min(centre.x, 1 - centre.x) * 0.86,
    y: 2 * Math.min(centre.y, 1 - centre.y) * 0.86
  }
  const wholeScale = (): number =>
    Math.min((frameHeight() * room.y) / Math.sin(TILT), frameHeight() * camera.aspect * room.x) /
    (RADIUS * 2)
  const steps = tenSteps(cloud.totalHours)
  const heroAt = new Vector3(pos[heroIndex * 3], pos[heroIndex * 3 + 1], pos[heroIndex * 3 + 2])
  const middle = new Vector3(0, 0, 0)

  // The overlay: the scale label in the free corner and the shrinking frame.
  const overlay = new Scene()
  const flat = new OrthographicCamera(0, 1, 1, 0, -1, 1)
  const label = document.createElement('canvas')
  label.width = 640
  label.height = 200
  const labelTex = new CanvasTexture(label)
  labelTex.colorSpace = SRGBColorSpace
  const labelMat = new MeshBasicMaterial({
    map: labelTex,
    transparent: true,
    opacity: 0,
    depthTest: false
  })
  const labelMesh = new Mesh(new PlaneGeometry(1, 1), labelMat)
  overlay.add(labelMesh)
  const squareGeo = new BufferGeometry()
  squareGeo.setAttribute(
    'position',
    new BufferAttribute(
      new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]),
      3
    )
  )
  const squareMat = new LineBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0,
    depthTest: false
  })
  const square = new LineLoop(squareGeo, squareMat)
  overlay.add(square)

  let width = ctx.width
  let height = ctx.height
  let shown = ''
  function drawLabel(text: string, sub: string): void {
    const key = `${text}|${sub}`
    if (key === shown) return
    shown = key
    const g = label.getContext('2d')!
    g.clearRect(0, 0, label.width, label.height)
    g.fillStyle = '#f4f4f2'
    g.textBaseline = 'alphabetic'
    g.font = `300 104px ${fontFamily()}`
    g.fillText(text, 8, 116)
    g.font = `400 34px ${fontFamily()}`
    g.globalAlpha = 0.7
    g.fillText(sub, 12, 172)
    g.globalAlpha = 1
    labelTex.needsUpdate = true
  }

  function resize(w: number, h: number): void {
    width = w
    height = h
    frameAt(camera, w, h, centre)
    flat.right = w
    flat.top = h
    flat.updateProjectionMatrix()
    // The label goes in the corner farthest from the text, bottom first.
    const lw = Math.min(260, w * 0.22)
    labelMesh.scale.set(lw, (lw * label.height) / label.width, 1)
    const box = ctx.textBox
    const right = 1 - box.right > box.left
    const margin = Math.max(24, w * 0.03)
    // Top corner: the galaxy sits mid-height, so the corner above it is clear.
    labelMesh.position.set(
      right ? w - margin - lw / 2 : margin + lw / 2,
      h - margin - labelMesh.scale.y / 2,
      0
    )
    const pr = ctx.renderer.getPixelRatio()
    starMat.uniforms.uFeather.value = 60 * pr
    ;(starMat.uniforms.uText.value as Vector4).set(
      box.left * w * pr,
      (1 - box.bottom) * h * pr,
      box.right * w * pr,
      (1 - box.top) * h * pr
    )
    const lx = labelMesh.position.x
    const ly = labelMesh.position.y
    ;(starMat.uniforms.uLabel.value as Vector4).set(
      (lx - lw / 2) * pr,
      (ly - labelMesh.scale.y / 2) * pr,
      (lx + lw / 2) * pr,
      (ly + labelMesh.scale.y / 2) * pr
    )
  }
  resize(width, height)

  const project = new Vector3()
  /**
   * The pull-out at time t: which step, the galaxy's scale, and the point it
   * is centred on - the hero while it is small, sliding to the galaxy's
   * middle by the time the whole year fits.
   */
  function place(t: number, seconds: number): void {
    const spans = [...steps.map((s) => scaleFor(s)), wholeScale()]
    const legs = spans.length - 1
    const total = legs * (HOLD_MS + ZOOM_MS)
    const tt = Math.min(t, total)
    const leg = Math.min(legs - 1, Math.floor(tt / (HOLD_MS + ZOOM_MS)))
    const within = tt - Math.max(0, leg) * (HOLD_MS + ZOOM_MS)
    const k = legs <= 0 ? 1 : t >= total ? 1 : easeInOut((within - HOLD_MS) / ZOOM_MS)
    const from = legs <= 0 ? spans[0] : spans[leg]
    const to = legs <= 0 ? spans[0] : spans[leg + 1]
    // Zoom on a log scale, so every tenfold step takes the same time and feels the same.
    const s = Math.exp(Math.log(from) + (Math.log(to) - Math.log(from)) * k)
    // The pivot slides to the middle only on the last step: any earlier, and
    // at that magnification the hero is thrown off the frame.
    const slide = legs <= 0 || t >= total ? 1 : leg === legs - 1 ? k : 0
    const pivot = project.copy(heroAt).lerp(middle, slide)
    galaxy.scale.setScalar(s)
    galaxy.rotation.y = -seconds * DRIFT.orbit
    pivot.applyAxisAngle(new Vector3(0, 1, 0), galaxy.rotation.y).multiplyScalar(s)
    galaxy.position.copy(pivot).negate()

    // The label: the step being held, or the whole year once out.
    const atEnd = t >= total
    const stepIndex = atEnd ? legs : k > 0.5 ? leg + 1 : leg
    if (stepIndex >= steps.length) {
      // The last step is a span, not a total: the headline already says the hours.
      drawLabel('1 year', 'across, one galaxy')
    } else {
      drawLabel(powerLabel(steps[stepIndex]), `hours across`)
    }
    // Fade the label out mid-zoom and back in for the next step.
    labelMat.opacity = atEnd ? 1 : 0.15 + 0.85 * Math.abs(1 - 2 * k)
    // The frame just left, shrinking to a square in the centre and staying
    // there through the next hold, as the film's does. Gone once out.
    const prev = k > 0 ? from : leg > 0 ? spans[leg - 1] : 0
    const side = prev > 0 && !atEnd ? (height * s) / prev : 0
    squareMat.opacity = side > 8 && side < height * 0.98 ? 0.5 * Math.min(1, side / 40) : 0
    const centreScreen = project.set(0, 0, 0).project(camera)
    square.position.set(((centreScreen.x + 1) / 2) * width, ((centreScreen.y + 1) / 2) * height, 0)
    square.scale.set(side, side, 1)
  }

  function draw(): void {
    const auto = ctx.renderer.autoClear
    ctx.renderer.render(scene, camera)
    ctx.renderer.autoClear = false
    ctx.renderer.clearDepth()
    ctx.renderer.render(overlay, flat)
    ctx.renderer.autoClear = auto
  }

  let skipped = false
  const endMs = Math.max(0, steps.length) * (HOLD_MS + ZOOM_MS)
  return {
    introMs: 0,
    frame(t) {
      const time = skipped ? t + endMs : t
      place(time, time / 1000)
      draw()
    },
    still() {
      place(Number.POSITIVE_INFINITY, 0)
      draw()
    },
    resize,
    skipIntro() {
      skipped = true
    },
    dispose() {
      for (const g of [starGeo, linkGeo, dustGeo, labelMesh.geometry, squareGeo]) g.dispose()
      for (const m of [starMat, linkMat, dustMat, labelMat, squareMat]) m.dispose()
      labelTex.dispose()
    }
  }
}

export default createScene
