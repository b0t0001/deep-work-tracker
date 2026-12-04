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
import { frame as frameFree } from '../kitC'
import { DRIFT, HAZE, HERO_GLOW, LENS } from '../look'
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
/*
 * **Fewer and fainter than the stars.** At 420 at full strength the
 * brushstrokes were most of the light in the frame, and the globe read as
 * *"a faint brown smudge"* - gold paint over the sessions rather than weather
 * around them. They are an underpainting: the stars are the subject.
 */
const CURRENTS = 260
/**
 * How bright a star from before this year is, against one from it.
 *
 * The globe is the **whole history**, not the year: three and a half years of
 * work standing there from the first frame, dim, with this year's sessions
 * arriving into the outer shell of it. A year on its own is a nice sphere and
 * says nothing about the year - this way the slide's figure has the thing it
 * is a fraction of sitting underneath it.
 */
const HISTORY = 0.42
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
  attribute float aYear;
  attribute vec3 aTint;
  uniform float uReveal;
  uniform float uHistory;
  uniform float uPixelRatio;
  varying vec3 vTint;
  varying float vFlare;
  varying float vLevel;
  void main() {
    float age = uReveal - aOrder;
    float landed = step(0.0, age);
    /* The history is simply there, from the first frame; only this year's
       sessions arrive. One branchless mix rather than two materials, because
       both sets are the same draw call. */
    float on = mix(1.0, landed, aYear);
    /* A star flares as it lands and settles within a fifth of a second of
       story time, so arrival reads as an event without leaving a bright spot. */
    vFlare = aYear * landed * exp(-age * 26.0);
    vLevel = mix(uHistory, 1.0, aYear);
    vTint = aTint;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    /* **Capped.** Perspective alone makes a near star enormous, and at this
       density with the host's bloom over it the globe photographed as a bank
       of white marshmallows. A star is a pinpoint; the halo is the finish
       pass's job, not the sprite's. The flare is allowed past the cap, because
       an arrival that cannot grow is not an arrival. */
    float px = clamp(aSize * (300.0 / -mv.z), 1.6, 9.0);
    gl_PointSize = on * px * uPixelRatio * (1.0 + vFlare * 1.4);
  }
`

const STAR_FRAG = `
  varying vec3 vTint;
  varying float vFlare;
  varying float vLevel;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    /*
     * **The closing scene's star, which is the one that reads.** This was a
     * soft sprite with a wide halo first (*"way too bright and glowy"* - at
     * this density every overlap added into a white blob), then a hard little
     * disc, which went the other way: *"barely visible, a faint brown
     * smudge"*. The profile that works on the same data two slides later is
     * three Gaussians on the squared radius - a tight hot core, a body, and a
     * weak halo - so the point is crisp without having an edge, and bright
     * without bleeding into its neighbours. Same figures as the closing scene.
     */
    float r2 = d * d;
    float core = exp(-r2 * 30.0);
    float body = exp(-r2 * 9.0) * 0.55;
    float halo = exp(-r2 * 2.6) * 0.16 * (1.0 - r2);
    float lit = (core + body + halo) * vLevel * 2.4;
    vec3 tint = mix(vTint * 1.1, vec3(1.0), clamp(core * 0.45 + vFlare * 0.5, 0.0, 1.0));
    gl_FragColor = vec4(tint * lit, lit);
  }
`

/*
 * The one hot light, at the core.
 *
 * Rui Huang's pictures are one source in haze and everything else near
 * monochrome; the finish pass supplies the haze, and this is the source. It is
 * a single point with a very wide, very soft sprite - not a light, since
 * nothing here is lit - so it costs one vertex and reads as the globe being
 * lit from inside rather than painted.
 */
const CORE_VERT = `
  uniform float uSize;
  uniform float uPixelRatio;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * uPixelRatio * (300.0 / -mv.z);
  }
`

const CORE_FRAG = `
  uniform vec3 uColour;
  uniform float uLevel;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float fall = pow(smoothstep(1.0, 0.0, d), 2.6);
    gl_FragColor = vec4(uColour * fall * uLevel, fall * uLevel * 0.85);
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
    float paint = dab * dab * vBright * 0.5;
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
  allRows,
  year,
  palette,
  textBox
}: SceneContext): WrappedScene {
  const history = starRows(allRows, [])
  /* The whole history is the globe; `rows` only decides which stars arrive. */
  const model = buildConstellation(history, history, 'sphere')
  const stamp = `${year}-`
  const scene = new Scene()
  const camera = new PerspectiveCamera(LENS.fov, width / height, LENS.near, LENS.far)

  /*
   * The sphere fits by its own radius, which is exact here - unlike a flat
   * field, a sphere's silhouette is a circle whatever the camera does. Nine
   * tenths of the half-angle leaves the rim clear of the edge.
   *
   * **Framed by `freeArea`, not by a world-space nudge.** It used to be aimed
   * at a fixed fraction of its own radius, which is a constant: at 1600x900
   * the globe grew past it and sat over the headline. The view offset moves
   * the picture with the window, and `scale` is how much of the frame the free
   * strip is - so the globe is drawn to fit that strip rather than the frame.
   */
  /*
   * **The distance is solved, not scaled by a constant.** A sphere of radius R
   * at distance d subtends `asin(R / d)`, and an angle lands at
   * `tan(angle) / tan(halfFov)` in normalised device coordinates - so the
   * largest the globe may be in each axis gives a tangent, and the smaller of
   * the two gives the distance. Dividing a one-axis fit by `freeArea`'s scale
   * instead drew it at 6.1 radii where 3.6 fits, which is a thumbnail in a
   * strip with room to spare.
   *
   * `freeArea.scale` is floored at 0.6 so it cannot stand in for the strip's
   * width: a 34% strip would be drawn as 60% of the frame and hang over the
   * headline, which is the fault being fixed.
   */
  const halfY = (LENS.fov * Math.PI) / 360
  /* Nine tenths of the strip: the stars fit it exactly at a full share, and
     their halo then runs off the edge of the window. */
  const across = Math.max(textBox.left, 1 - textBox.right) * 0.88
  let fit = RADIUS * 4
  const refit = (w: number, h: number): void => {
    const halfX = Math.atan(Math.tan(halfY) * (w / h))
    const widest = Math.min(across * Math.tan(halfX), 0.9 * Math.tan(halfY))
    fit = (RADIUS * 1.04) / Math.sin(Math.atan(widest))
    frameFree(camera, w, h, textBox)
  }
  refit(width, height)

  const stars: Star[] = model.stars
  const count = Math.max(1, stars.length)
  const position = new Float32Array(count * 3)
  const order = new Float32Array(count)
  const size = new Float32Array(count)
  const ofYear = new Float32Array(count)
  const tint = new Float32Array(count * 3)
  /* Order is normalised across **this year's** stars, so they arrive evenly
     over the intro however much history sits under them. */
  const yearCount = Math.max(1, stars.filter((s) => s.row.date.startsWith(stamp)).length)
  let seen = 0
  const spectrum = Object.values(palette.hues).map((hex) => new Color(hex))
  const colour = new Color()

  stars.forEach((star, i) => {
    position[i * 3] = star.x
    position[i * 3 + 1] = star.y
    position[i * 3 + 2] = star.z
    // Date order: `buildConstellation` returns its stars chronologically.
    const thisYear = star.row.date.startsWith(stamp)
    ofYear[i] = thisYear ? 1 : 0
    if (thisYear) seen += 1
    order[i] = seen / yearCount
    // Output decides size, as in the panel; a session that recorded none is small.
    size[i] = (thisYear ? 1.8 : 1.3) + (star.output ?? 0.15) * 2.8
    /* The project's hue, but mostly starlight. With no legend on the slide the
       hue carries nothing readable, and a full-spectrum globe photographs as
       confetti; a hint of it keeps the arms distinguishable without that. */
    /* The hint is slight: this look is one hot light and everything else near
       monochrome, and at a stronger mix the globe read as a disco ball. */
    colour.copy(spectrum[star.wedge % spectrum.length]).lerp(STARLIGHT, 0.6)
    tint[i * 3] = colour.r
    tint[i * 3 + 1] = colour.g
    tint[i * 3 + 2] = colour.b
  })

  const starGeometry = new BufferGeometry()
  starGeometry.setAttribute('position', new BufferAttribute(position, 3))
  starGeometry.setAttribute('aOrder', new BufferAttribute(order, 1))
  starGeometry.setAttribute('aSize', new BufferAttribute(size, 1))
  starGeometry.setAttribute('aYear', new BufferAttribute(ofYear, 1))
  starGeometry.setAttribute('aTint', new BufferAttribute(tint, 3))

  const shared = {
    uReveal: { value: 0 },
    uHistory: { value: HISTORY },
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

  const coreGeometry = new BufferGeometry()
  coreGeometry.setAttribute('position', new BufferAttribute(new Float32Array(3), 3))
  const coreUniforms = {
    uSize: { value: RADIUS * 20 },
    uPixelRatio: { value: renderer.getPixelRatio() },
    uColour: { value: new Color(HERO_GLOW) },
    uLevel: { value: 0 }
  }
  const coreMaterial = new ShaderMaterial({
    uniforms: coreUniforms,
    vertexShader: CORE_VERT,
    fragmentShader: CORE_FRAG,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending
  })
  scene.add(new Points(coreGeometry, coreMaterial))

  scene.background = new Color(HAZE)

  let skipped = false

  const place = (progress: number, t: number): void => {
    const p = ease(progress)
    shared.uReveal.value = p
    shared.uTime.value = t * 0.001
    /* The core comes up with the flight: at the start the camera is inside it
       and a full-strength glow would be a white screen. */
    coreUniforms.uLevel.value = 0.08 + 0.42 * p
    /* In from close to the core and out to the fit, turning as it goes, so the
       globe assembles around the camera rather than in front of it. */
    const distance = fit * (0.28 + 0.72 * p)
    const angle = 0.9 * (1 - p) + t * 0.001 * TURN
    camera.position.set(
      Math.sin(angle) * distance,
      RADIUS * 0.26 * p + Math.sin(angle * 2.3) * fit * DRIFT.bob,
      Math.cos(angle) * distance
    )
    camera.lookAt(0, 0, 0)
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
      refit(w, h)
    },
    dispose(): void {
      starGeometry.dispose()
      starMaterial.dispose()
      currentGeometry.dispose()
      currentMaterial.dispose()
      coreGeometry.dispose()
      coreMaterial.dispose()
    }
  }
}
