/**
 * `hours`: the year's sessions arriving one by one as a globe of stars, in
 * currents of light.
 *
 * Two things the user asked for, in one scene. The constellation, because the
 * opening slide is the whole year and the panel they already know is the whole
 * history - *"i want the stars popping up to be the SPHERE mode, not the disk
 * mode"* - so this is `place`'s sphere, whatever the viewer has the panel set
 * to: a globe reads as a world, a disc reads as a chart, and the opening slide
 * wants the first. And the currents, which are Van Gogh's: brushstroke arcs
 * that turn faster near the core than at the rim, so the sky moves the way
 * *Starry Night*'s does rather than spinning as one plate.
 *
 * **The geometry is `shared/constellation.ts`, not a second copy.** The panel
 * and this scene place a session in exactly the same way, so the globe here is
 * the globe there; only the camera and the light differ. `starRows(rows, [])`
 * passes no clock, which is right: a scene has no `sessionClock`, and without
 * it a sitting is joined by date and project rather than guessed from a gap.
 *
 * **Everything that moves, moves in a shader.** The reveal is one uniform
 * compared against a per-star attribute, and a current's turn is its radius
 * and the clock; no buffer is rewritten after it is built, and the whole scene
 * is two draw calls. That is what keeps it inside the panel's budget while the
 * timer is running.
 *
 * There is no gold here. The house rule lights the one element the headline is
 * about, and this headline is a sum of every star on screen - picking one to
 * gild would be picking at random.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial
} from 'three'
import { buildConstellation, RADIUS, starRows, type Star } from '@shared/constellation'
import { DRIFT, HAZE, LENS } from '../look'
import type { SceneContext, WrappedScene } from '../scene'

const INTRO_MS = 2800
/**
 * Radians a second the globe turns, from the first frame.
 *
 * **No idle wait.** The Analytics panel holds still for three seconds before
 * it starts, because it is a panel you might be reading; a slide is a shot,
 * and a shot that opens on a still object reads as a picture of one. At this
 * rate it is round in about fifty seconds - slow enough to follow one arm,
 * fast enough that the first second says it is moving.
 */
const TURN = 0.12

/** What a star is mostly made of, whatever its project. */
const STARLIGHT = new Color('#dfe9ff')
/** Brushstrokes of light. One draw call, so the count is about looks. */
const CURRENTS = 300
/** Dabs along one stroke. A line cannot be thickened in WebGL - see below. */
const DABS = 18
/** Each stroke is this many radians of its circle. */
const ARC = 0.95

function ease(t: number): number {
  const x = Math.min(1, Math.max(0, t))
  return x * x * (3 - 2 * x)
}

const STAR_VERT = `
  attribute float aOrder;
  attribute float aSize;
  attribute vec3 aTint;
  uniform float uReveal;
  uniform float uPixelRatio;
  varying vec3 vTint;
  varying float vFlare;
  void main() {
    float age = uReveal - aOrder;
    float on = step(0.0, age);
    /* A star flares as it lands and settles within a fifth of a second of
       story time, so arrival reads as an event without leaving a bright spot. */
    vFlare = on * exp(-age * 26.0);
    vTint = aTint;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = on * aSize * uPixelRatio * (1.0 + vFlare * 2.4) * (300.0 / -mv.z);
  }
`

const STAR_FRAG = `
  varying vec3 vTint;
  varying float vFlare;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float body = smoothstep(1.0, 0.0, d);
    float core = pow(body, 3.0);
    vec3 tint = mix(vTint, vec3(1.0), vFlare * 0.75);
    gl_FragColor = vec4(tint * (core + body * 0.3), core * 0.95 + body * 0.2);
  }
`

/*
 * **A stroke is a row of soft dabs, not a line.** WebGL ignores `linewidth`
 * on every desktop driver, so a `LineSegments` current is one hairline pixel
 * wide however bright it is - which photographed as red scratches over the
 * stars rather than as paint. Points carry a sprite, so a dab can be as wide
 * and as soft as a loaded brush, and overlapping dabs under additive blending
 * build the thick ridge of a Van Gogh stroke.
 */
const CURRENT_VERT = `
  attribute float aAngle;
  attribute float aRadius;
  attribute float aBright;
  attribute float aLoad;
  attribute float aSize;
  uniform float uTime;
  uniform float uReveal;
  uniform float uPixelRatio;
  varying float vBright;
  varying float vLoad;
  void main() {
    vLoad = aLoad;
    /*
     * Differential rotation: the inner strokes sweep round faster than the
     * outer ones, which is what keeps the sky from reading as one turning
     * plate. The sine in y is the stroke's own curl.
     */
    float spin = mix(0.46, 0.13, clamp(aRadius / ${RADIUS.toFixed(1)}, 0.0, 1.0));
    float ang = aAngle + uTime * spin + sin(position.y * 0.5 + uTime * 0.3) * 0.22;
    vec4 mv = modelViewMatrix * vec4(cos(ang) * aRadius, position.y, sin(ang) * aRadius, 1.0);
    vBright = aBright * uReveal;
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPixelRatio * (300.0 / -mv.z);
  }
`

const CURRENT_FRAG = `
  uniform vec3 uCool;
  uniform vec3 uWarm;
  varying float vBright;
  varying float vLoad;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float dab = smoothstep(1.0, 0.0, d);
    float paint = dab * dab * vBright;
    /* The colour runs along the stroke, not with its brightness: gold where
       the brush landed, the night's blue where it ran dry. Keyed to
       brightness instead, every stroke was one colour and the pair read as a
       single gold cloud. */
    gl_FragColor = vec4(mix(uCool, uWarm, vLoad) * paint, paint * 0.4);
  }
`

export default function hours({
  renderer,
  width,
  height,
  rows,
  allRows,
  palette
}: SceneContext): WrappedScene {
  const model = buildConstellation(starRows(rows, []), starRows(allRows, []), 'sphere')
  const scene = new Scene()
  const camera = new PerspectiveCamera(LENS.fov, width / height, LENS.near, LENS.far)

  /*
   * The sphere fits by its own radius, which is exact here - unlike a flat
   * field, a sphere's silhouette is a circle whatever the camera does. Nine
   * tenths of the half-angle leaves the rim clear of the edge.
   */
  const fit = (RADIUS * 1.08) / Math.sin(((LENS.fov * Math.PI) / 180 / 2) * 0.9)
  /* The globe sits right of centre, because `textBox` gives the type the left
     two thirds. Done by aiming the camera, so the drift still orbits the globe. */
  const aimX = -RADIUS * 0.52

  const stars: Star[] = model.stars
  const count = Math.max(1, stars.length)
  const position = new Float32Array(count * 3)
  const order = new Float32Array(count)
  const size = new Float32Array(count)
  const tint = new Float32Array(count * 3)
  const spectrum = palette.spectrum.map((hex) => new Color(hex))
  const colour = new Color()

  stars.forEach((star, i) => {
    position[i * 3] = star.x
    position[i * 3 + 1] = star.y
    position[i * 3 + 2] = star.z
    // Date order: `buildConstellation` returns its stars chronologically.
    order[i] = i / count
    // Output decides size, as in the panel; a session that recorded none is small.
    size[i] = 1.5 + (star.output ?? 0.15) * 2.6
    /* The project's hue, but mostly starlight. With no legend on the slide the
       hue carries nothing readable, and a full-spectrum globe photographs as
       confetti; a hint of it keeps the arms distinguishable without that. */
    colour.copy(spectrum[star.wedge % spectrum.length]).lerp(STARLIGHT, 0.62)
    tint[i * 3] = colour.r
    tint[i * 3 + 1] = colour.g
    tint[i * 3 + 2] = colour.b
  })

  const starGeometry = new BufferGeometry()
  starGeometry.setAttribute('position', new BufferAttribute(position, 3))
  starGeometry.setAttribute('aOrder', new BufferAttribute(order, 1))
  starGeometry.setAttribute('aSize', new BufferAttribute(size, 1))
  starGeometry.setAttribute('aTint', new BufferAttribute(tint, 3))

  const shared = {
    uReveal: { value: 0 },
    uPixelRatio: { value: renderer.getPixelRatio() },
    uTime: { value: 0 },
    /* Van Gogh's two: the night's blue, and the gold the strokes are loaded
       with. Not the slide's spectrum - this is the one scene whose colour is
       the painting's rather than the story's. */
    uCool: { value: new Color('#2a4a9c') },
    uWarm: { value: new Color('#f6d57a') }
  }

  const starMaterial = new ShaderMaterial({
    uniforms: shared,
    vertexShader: STAR_VERT,
    fragmentShader: STAR_FRAG,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending
  })
  const points = new Points(starGeometry, starMaterial)
  scene.add(points)

  /* The currents: strokes scattered through the globe's shell, each a run of
     dabs the shader sweeps round at its own rate. */
  const dabs = CURRENTS * DABS
  const cPos = new Float32Array(dabs * 3)
  const cAngle = new Float32Array(dabs)
  const cRadius = new Float32Array(dabs)
  const cBright = new Float32Array(dabs)
  const cLoad = new Float32Array(dabs)
  const cSize = new Float32Array(dabs)
  for (let stroke = 0; stroke < CURRENTS; stroke += 1) {
    /* Scattered through the shell rather than on it, so the currents read as
       weather around the stars instead of a wire cage over them. */
    const lat = Math.acos(1 - 2 * ((stroke + 0.5) / CURRENTS)) - Math.PI / 2
    const shell = RADIUS * (0.5 + 0.7 * Math.abs(Math.sin(stroke * 2.399963)))
    const r = Math.cos(lat) * shell
    const y = Math.sin(lat) * shell * 0.7
    const a = (stroke * 2.399963) % (Math.PI * 2)
    const load = 0.3 + 0.7 * Math.pow(Math.abs(Math.sin(stroke * 1.61803)), 2)
    for (let d = 0; d < DABS; d += 1) {
      const along = d / (DABS - 1)
      const i = stroke * DABS + d
      cPos[i * 3 + 1] = y
      cAngle[i] = a + along * ARC
      cRadius[i] = r
      /* Loaded at the head and dry at the tail, which is the shape of a
         brushstroke and the reason a current has a direction at all. */
      cBright[i] = load * Math.pow(1 - along, 1.6)
      cLoad[i] = Math.pow(1 - along, 2)
      cSize[i] = 1.3 + 1.7 * (1 - along)
    }
  }
  const currentGeometry = new BufferGeometry()
  currentGeometry.setAttribute('position', new BufferAttribute(cPos, 3))
  currentGeometry.setAttribute('aAngle', new BufferAttribute(cAngle, 1))
  currentGeometry.setAttribute('aRadius', new BufferAttribute(cRadius, 1))
  currentGeometry.setAttribute('aBright', new BufferAttribute(cBright, 1))
  currentGeometry.setAttribute('aLoad', new BufferAttribute(cLoad, 1))
  currentGeometry.setAttribute('aSize', new BufferAttribute(cSize, 1))
  const currentMaterial = new ShaderMaterial({
    uniforms: shared,
    vertexShader: CURRENT_VERT,
    fragmentShader: CURRENT_FRAG,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending
  })
  const currents = new Points(currentGeometry, currentMaterial)
  scene.add(currents)

  scene.background = new Color(HAZE)

  let skipped = false

  const place = (progress: number, t: number): void => {
    const p = ease(progress)
    shared.uReveal.value = p
    shared.uTime.value = t * 0.001
    /* In from close to the core and out to the fit, turning as it goes, so the
       globe assembles around the camera rather than in front of it. */
    const distance = fit * (0.28 + 0.72 * p)
    const angle = 0.9 * (1 - p) + t * 0.001 * TURN
    camera.position.set(
      aimX + Math.sin(angle) * distance,
      RADIUS * 0.26 * p + Math.sin(angle * 2.3) * fit * DRIFT.bob,
      Math.cos(angle) * distance
    )
    camera.lookAt(aimX, 0, 0)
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
    },
    dispose(): void {
      starGeometry.dispose()
      starMaterial.dispose()
      currentGeometry.dispose()
      currentMaterial.dispose()
    }
  }
}
