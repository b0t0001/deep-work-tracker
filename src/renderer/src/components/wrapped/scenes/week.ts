/**
 * `week`: the year's weeks as the Voyager Golden Record, with the tonearm
 * dropping onto the biggest one.
 *
 * One groove per week, outermost first, cut from the same weekly bars the
 * slide already carried - so the record and the headline read the same
 * figures. A week's hours set how bright and how wide its groove is cut; the
 * biggest is the one gold groove, and the arm comes in over the intro and sets
 * down on it, which is what turns a figure into a moment.
 *
 * **The grooves are painted by a shader, not built as geometry.** Fifty-two
 * rings of line segments would be fifty-two thousand vertices and a draw call
 * each, and a line in WebGL is one pixel wide however bright it is - so a busy
 * week could not be cut any deeper than a quiet one. One ring mesh with the
 * weeks in a 52-pixel texture is a single draw call, gives every groove a real
 * width, and lets the lacquer's highlight travel without touching a buffer.
 *
 * The record turns, and the only thing that shows it is that highlight - a
 * groove is a circle, so a spinning disc of circles is a still disc. That is
 * why the sweep exists rather than being decoration.
 */
import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  DataTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  PerspectiveCamera,
  RedFormat,
  RingGeometry,
  Scene,
  ShaderMaterial,
  Vector3
} from 'three'
import { DRIFT, HAZE, HERO_GLOW, HERO_GOLD, LENS } from '../look'
import type { SceneContext, WrappedScene } from '../scene'

const INTRO_MS = 2600
/** The record's outer radius; everything else is a fraction of it. */
const R = 10
/** Where the grooves stop and the label begins. */
const LABEL = 0.26
/** The camera's angle above the record. */
const ELEVATION = 0.52
/** The pivot sits outside the rim, as a real arm's does. */
const PIVOT = { d: 1.42, length: 1.3 }

function settle(t: number): number {
  const x = Math.min(1, Math.max(0, t))
  return 1 - Math.pow(1 - x, 3)
}

/*
 * **The flat coordinate is `position.xz`, not `position.xy`.** The ring is
 * authored in the xy plane and laid down with `rotateX`, which bakes the
 * rotation into the vertices - so by the time the shader sees them y is zero
 * and the radius lives in x and z. Reading xy gave `r = |x|`, which painted
 * the grooves as radial streaks across a disc with two bites out of it: a
 * picture that looks like a bug in the groove maths and is a bug in one
 * swizzle.
 */
const DISC_VERT = `
  varying vec2 vFlat;
  void main() {
    vFlat = vec2(position.x, position.z);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

/*
 * `uWeeks` is a 52x1 texture rather than a uniform array: WebGL1 forbids
 * indexing a uniform array with anything but a constant in a fragment shader,
 * and a texture lookup is the portable way to read a per-groove value. Nearest
 * filtering, so a groove reads its own week and not a blend of two.
 */
const DISC_FRAG = `
  uniform sampler2D uWeeks;
  uniform float uCount;
  uniform float uInner;
  uniform float uOuter;
  uniform float uHero;
  uniform float uTime;
  uniform vec3 uLacquer;
  uniform vec3 uGold;
  uniform vec3 uGlow;
  varying vec2 vFlat;

  void main() {
    float r = length(vFlat);
    float t = clamp((uOuter - r) / (uOuter - uInner), 0.0, 1.0);
    float k = floor(t * uCount);
    float hours = texture2D(uWeeks, vec2((k + 0.5) / uCount, 0.5)).r;

    /*
     * The groove itself: one cut per week, as wide as the week was long.
     *
     * Widened to at least a pixel (fwidth) before it is drawn. No backticks
     * in here: this comment is inside a template literal, and one would end it. Fifty-two
     * hard rings across a foreshortened disc is a grating finer than the
     * screen, and the first version photographed as interference rings -
     * which read as a shader fault rather than as aliasing. Letting a groove
     * grow to the sampling rate where it is too fine to resolve is what a
     * mipmap would do for a texture.
     */
    float groove = t * uCount;
    float within = abs(fract(groove) - 0.5) * 2.0;
    float wide = 0.35 + 0.6 * hours;
    float aa = max(fwidth(groove) * 2.0, 0.03);
    float cut = smoothstep(wide + aa, max(0.0, wide - aa), within);

    /* The lacquer's highlight, travelling round. A disc of circles cannot show
       that it is turning; this is what does. */
    float sweep = pow(max(0.0, cos(atan(vFlat.y, vFlat.x) - uTime * 0.55)), 7.0);

    vec3 base = uLacquer * (0.34 + 0.5 * hours);
    vec3 colour = base + uGold * cut * (0.2 + 0.7 * hours) + uGold * sweep * 0.5;

    /* The one gold groove: the week the headline is about. */
    float hero = smoothstep(1.4, 0.0, abs(k - uHero));
    colour += uGlow * hero * (cut * 0.9 + 0.25);

    gl_FragColor = vec4(colour, 1.0);
  }
`

export default function week({
  renderer,
  width,
  height,
  slide,
  palette
}: SceneContext): WrappedScene {
  const chart = slide.chart
  const bars = chart !== undefined && chart.kind === 'bars' ? chart.bars : []
  const count = Math.max(1, bars.length)
  const peak = Math.max(0.0001, ...bars.map((b) => b.value), 0.0001)
  const heroAt = Math.max(
    0,
    bars.findIndex((b) => b.peak === true)
  )

  const scene = new Scene()
  scene.background = new Color(HAZE)
  const camera = new PerspectiveCamera(LENS.fov, width / height, LENS.near, LENS.far)

  const seen = R * Math.sin(ELEVATION) + R * 0.3 * Math.cos(ELEVATION)
  const fit = (Math.max(R, seen) * 1.1) / Math.sin(((LENS.fov * Math.PI) / 180 / 2) * 0.92)
  const aimX = -R * 0.5

  /* The weeks, one texel each, newest groove innermost. */
  const data = new Uint8Array(count)
  bars.forEach((bar, i) => {
    data[i] = Math.round(255 * Math.min(1, bar.value / peak))
  })
  const weeks = new DataTexture(data, count, 1, RedFormat)
  weeks.minFilter = NearestFilter
  weeks.magFilter = NearestFilter
  weeks.needsUpdate = true

  const discGeometry = new RingGeometry(R * LABEL, R, 128, 1)
  // Built in the xy plane; lay it down so y is up, as every other scene has it.
  discGeometry.rotateX(-Math.PI / 2)
  const discMaterial = new ShaderMaterial({
    uniforms: {
      uWeeks: { value: weeks },
      uCount: { value: count },
      uInner: { value: R * LABEL },
      uOuter: { value: R },
      uHero: { value: heroAt },
      uTime: { value: 0 },
      uLacquer: {
        value: new Color('#2b2419').lerp(
          new Color(Object.values(palette.hues)[0] ?? '#ff2e88'),
          0.12
        )
      },
      uGold: { value: new Color(HERO_GOLD) },
      uGlow: { value: new Color(HERO_GLOW) }
    },
    vertexShader: DISC_VERT,
    fragmentShader: DISC_FRAG
  })
  const disc = new Mesh(discGeometry, discMaterial)
  scene.add(disc)

  /* The label, and the spindle through it. */
  const labelGeometry = new CylinderGeometry(R * LABEL, R * LABEL, 0.16, 64)
  /* Engraved bronze, not the slide's colour: a flat disc of spectrum at the
     centre of a gold record reads as a sticker stuck on it, and the slide's
     own colour is already carrying the headline. */
  const labelMaterial = new MeshBasicMaterial({ color: new Color('#6d5425') })
  const label = new Mesh(labelGeometry, labelMaterial)
  label.position.y = 0.04
  scene.add(label)
  const spindleGeometry = new CylinderGeometry(R * 0.022, R * 0.022, 0.9, 16)
  const steel = new MeshBasicMaterial({ color: new Color('#99a1ac') })
  const spindle = new Mesh(spindleGeometry, steel)
  spindle.position.y = 0.45
  scene.add(spindle)

  /*
   * The arm. Built along +x from its pivot, so where it points is one
   * rotation: three.js sends +x to (cos f, 0, -sin f) for `rotation.y = f`, so
   * the direction it lies in is `-f` in the (x, z) plane the record is in.
   */
  const pivotAt = new Vector3(R * PIVOT.d * 0.72, 0, R * PIVOT.d * 0.72)
  const D = Math.hypot(pivotAt.x, pivotAt.z)
  const L = R * PIVOT.length
  const arm = new Group()
  arm.position.copy(pivotAt)
  const tubeGeometry = new BoxGeometry(L, R * 0.018, R * 0.022)
  const tube = new Mesh(tubeGeometry, steel)
  tube.position.x = L / 2
  arm.add(tube)
  const headGeometry = new BoxGeometry(R * 0.08, R * 0.045, R * 0.05)
  const head = new Mesh(headGeometry, steel)
  head.position.set(L, -R * 0.02, 0)
  arm.add(head)
  const baseGeometry = new CylinderGeometry(R * 0.05, R * 0.065, R * 0.09, 20)
  const base = new Mesh(baseGeometry, steel)
  arm.add(base)
  scene.add(arm)

  /*
   * Where the arm must point to sit over a groove at radius `r`: the triangle
   * pivot - centre - stylus, solved for the angle at the pivot. A tonearm's
   * whole shape comes from this, which is why it is computed rather than two
   * angles picked by eye.
   */
  const toCentre = Math.atan2(-pivotAt.z, -pivotAt.x)
  const aimAtRadius = (r: number): number => {
    const cos = (D * D + L * L - r * r) / (2 * D * L)
    return toCentre + Math.acos(Math.min(1, Math.max(-1, cos)))
  }
  const parked = aimAtRadius(R * 1.12)
  const heroRadius = R - (R - R * LABEL) * ((heroAt + 0.5) / count)
  const onGroove = aimAtRadius(heroRadius)

  let skipped = false

  const place = (progress: number, t: number): void => {
    const p = settle(progress)
    const angle = parked + (onGroove - parked) * p
    arm.rotation.y = -angle
    /* The set-down: the arm rides a little high while it swings across and
       comes down over the last fifth, which is the order a real one does it in
       and the only part of the gesture anyone would notice missing. */
    arm.position.y = R * 0.26 * (1 - Math.min(1, Math.max(0, (p - 0.75) / 0.25))) + R * 0.035
    discMaterial.uniforms.uTime.value = t * 0.001
    const drift = Math.sin(Math.max(0, t - INTRO_MS) * 0.0004) * DRIFT.orbit
    camera.position.set(
      aimX + Math.sin(drift) * fit * Math.cos(ELEVATION),
      fit * Math.sin(ELEVATION),
      Math.cos(drift) * fit * Math.cos(ELEVATION)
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
      discGeometry.dispose()
      discMaterial.dispose()
      weeks.dispose()
      labelGeometry.dispose()
      labelMaterial.dispose()
      spindleGeometry.dispose()
      tubeGeometry.dispose()
      headGeometry.dispose()
      baseGeometry.dispose()
      steel.dispose()
    }
  }
}
