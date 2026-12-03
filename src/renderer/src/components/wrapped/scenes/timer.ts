/**
 * The timer slide: the app's own ring dial, cast in polished metal and
 * floating in the dark, sweeping out the favourite timer length in gold from
 * twelve o'clock, clockwise, with the same round cap the app's ring has.
 *
 * Around it, a bezel of sixty ticks, and a pin at each of the other lengths
 * most often set, sized by how often - the slide's chart, in metal.
 *
 * The chrome reflects a small studio of softboxes rendered once into an
 * environment map, so there are no lights to pay for each frame. Five draw
 * calls: backdrop, track, sweep, caps, bezel and pins.
 */
import {
  AdditiveBlending,
  BoxGeometry,
  CircleGeometry,
  Color,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PMREMGenerator,
  PlaneGeometry,
  Quaternion,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type Texture
} from 'three'
import { dialSweep, timerLengths } from '@shared/wrappedScenes/timer'
import { HAZE, HERO_GLOW, HERO_GOLD } from '../look'
import type { SceneFactory } from '../scene'
import {
  backdrop,
  calmUniforms,
  disposeAll,
  drift,
  ease,
  frame,
  freeArea,
  hazeScene,
  houseCamera,
  shaderColor,
  spectrumAt
} from '../kitC'

const RADIUS = 3
/** The app's ring is 12 px of stroke on a 196 px dial; the tube keeps that. */
const TUBE = (RADIUS * 12) / 184
const SWEEP_FROM = 500
const SWEEP_TO = 2700

/** A studio of softboxes for the metal to reflect, rendered once. */
function studio(ctx: Parameters<SceneFactory>[0]): Texture {
  const room = new Scene()
  room.background = new Color(HAZE)
  const panel = (w: number, h: number, colour: Color, at: Vector3): void => {
    const mesh = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: colour }))
    mesh.position.copy(at)
    mesh.lookAt(0, 0, 0)
    room.add(mesh)
  }
  const white = new Color(1, 1, 1)
  panel(14, 3, white.clone().multiplyScalar(6), new Vector3(0, 9, 3))
  panel(2.5, 12, white.clone().multiplyScalar(4.5), new Vector3(-10, 1, 4))
  panel(10, 1.2, white.clone().multiplyScalar(2.5), new Vector3(0, 2, 12))
  panel(2, 10, new Color('#9fb6d8').multiplyScalar(3), new Vector3(10, 0, -2))
  // Spectrum touches only the edges of the reflections, as an accent.
  panel(
    8,
    0.8,
    spectrumAt(ctx.palette.spectrum, 1, '#6f8cff').multiplyScalar(1.4),
    new Vector3(0, -8, 6)
  )
  panel(
    0.8,
    6,
    spectrumAt(ctx.palette.spectrum, 3, '#b07cff').multiplyScalar(1.2),
    new Vector3(6, -4, 8)
  )
  const pmrem = new PMREMGenerator(ctx.renderer)
  const target = pmrem.fromScene(room, 0.03)
  pmrem.dispose()
  disposeAll(room)
  return target.texture
}

const timer: SceneFactory = (ctx) => {
  const lengths = timerLengths(ctx.rows)
  const favourite = lengths.favourite ?? 0
  const { fraction, faceMinutes } = dialSweep(favourite)
  const most = Math.max(...lengths.lengths.map(([, n]) => n), 1)

  const scene = hazeScene(40)
  const environment = studio(ctx)
  scene.environment = environment
  const camera = houseCamera(ctx.width, ctx.height, ctx.textBox)
  const pixelRatio = ctx.renderer.getPixelRatio()
  const calm = calmUniforms(ctx.width, ctx.height, ctx.textBox, pixelRatio)
  const free = freeArea(ctx.textBox)

  // A soft cool light behind the dial, so the metal's silhouette reads.
  scene.add(
    backdrop(
      /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      uniform vec3 haze;
      uniform vec2 centre;
      uniform vec2 resolution;
      void main() {
        vec2 d = (vUv - centre) * vec2(resolution.x / resolution.y, 1.0);
        float r = length(d);
        vec3 c = haze + vec3(0.05, 0.06, 0.08) * exp(-r * r * 6.0);
        gl_FragColor = vec4(c, 1.0);
      }
    `,
      { ...calm, haze: { value: shaderColor(HAZE) }, centre: { value: [free.x, 1 - free.y] } }
    )
  )

  const dial = new Mesh() // a group that turns as one
  dial.rotation.set(-0.22, 0.38, 0)
  scene.add(dial)

  const steel = new MeshStandardMaterial({ color: '#7d838d', metalness: 1, roughness: 0.28 })
  const track = new Mesh(new TorusGeometry(RADIUS, TUBE, 32, 160), steel)
  dial.add(track)
  // Black enamel behind the ring, so the metal has something to stand on.
  const face = new Mesh(
    new CircleGeometry(RADIUS + TUBE * 4.2, 96),
    new MeshStandardMaterial({ color: '#0a0c11', metalness: 0.5, roughness: 0.42 })
  )
  face.position.z = -TUBE * 1.4
  dial.add(face)

  // The sweep: a full gold torus, cut at the swept angle in its shader.
  const sweep = { value: 0 }
  const gold = new MeshStandardMaterial({
    color: HERO_GOLD,
    metalness: 1,
    roughness: 0.16,
    emissive: new Color(HERO_GLOW),
    emissiveIntensity: 0.08
  })
  const goldCut = gold.clone()
  goldCut.onBeforeCompile = (shader) => {
    shader.uniforms.sweep = sweep
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRing;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRing = position.xy;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRing;\nuniform float sweep;')
      .replace(
        '#include <clipping_planes_fragment>',
        // Clockwise from twelve o'clock, as the app's ring is drawn.
        '#include <clipping_planes_fragment>\nfloat a = atan(vRing.x, vRing.y);\nif (a < 0.0) a += 6.2831853;\nif (a > sweep * 6.2831853) discard;'
      )
  }
  const arc = new Mesh(new TorusGeometry(RADIUS, TUBE * 1.18, 32, 200), goldCut)
  arc.position.z = 0.02
  dial.add(arc)

  // Round caps at both ends of the sweep, like the app's stroke-linecap.
  const caps = new InstancedMesh(new SphereGeometry(TUBE * 1.18, 24, 16), gold, 2)
  dial.add(caps)
  const capAt = (i: number, turn: number): void => {
    const a = turn * Math.PI * 2
    caps.setMatrixAt(
      i,
      new Matrix4().makeTranslation(Math.sin(a) * RADIUS, Math.cos(a) * RADIUS, 0.02)
    )
    caps.instanceMatrix.needsUpdate = true
  }

  // The bezel: sixty ticks, every fifth long, then a pin per popular length.
  const others = lengths.lengths.filter(([min]) => min !== favourite)
  const bezel = new InstancedMesh(new BoxGeometry(1, 1, 1), steel, 60)
  // Enamel, not metal: a metal pin only shows what it reflects, which here is dark.
  const pins = new InstancedMesh(
    new SphereGeometry(1, 16, 12),
    new MeshStandardMaterial({ metalness: 0.1, roughness: 0.35 }),
    Math.max(1, others.length)
  )
  pins.count = others.length
  const m = new Matrix4()
  const q = new Quaternion()
  const z = new Vector3(0, 0, 1)
  for (let i = 0; i < 60; i += 1) {
    const a = (i / 60) * Math.PI * 2
    const long = i % 5 === 0
    const r = RADIUS + TUBE * 2.6 + (long ? 0.16 : 0.1)
    q.setFromAxisAngle(z, -a)
    m.compose(
      new Vector3(Math.sin(a) * r, Math.cos(a) * r, 0),
      q,
      new Vector3(long ? 0.06 : 0.035, long ? 0.32 : 0.18, 0.06)
    )
    bezel.setMatrixAt(i, m)
  }
  others.forEach(([min, n], k) => {
    const a = (Math.min(min, faceMinutes) / faceMinutes) * Math.PI * 2
    const s = 0.07 + 0.1 * Math.sqrt(n / most)
    const r = RADIUS + TUBE * 2.6 + 0.62
    q.setFromAxisAngle(z, -a + Math.PI / 4)
    m.compose(new Vector3(Math.sin(a) * r, Math.cos(a) * r, 0), q, new Vector3(s, s, s))
    pins.setMatrixAt(k, m)
    pins.setColorAt(k, spectrumAt(ctx.palette.spectrum, k, '#9fb6d8'))
  })
  for (let i = 0; i < 60; i += 1) bezel.setColorAt(i, new Color(1, 1, 1))
  dial.add(bezel)
  if (others.length > 0) dial.add(pins)

  // The tip of the sweep burns as it travels, then settles to a glint.
  const tipStrength = { value: 0 }
  const tip = new Mesh(
    new PlaneGeometry(1, 1),
    new ShaderMaterial({
      uniforms: { strength: tipStrength, tint: { value: shaderColor(HERO_GLOW) } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          mv.xy += position.xy * 2.4;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        uniform float strength; uniform vec3 tint;
        void main() {
          float r = length(vUv - 0.5) * 2.0;
          gl_FragColor = vec4(tint * (exp(-r * 6.0) + 0.6 * exp(-r * 16.0)) * strength, 1.0);
        }
      `,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false
    })
  )
  tip.frustumCulled = false
  dial.add(tip)

  let skipped = 0
  const distance = 13.5 / Math.pow(free.scale, 0.8)
  const draw = (t: number, still: boolean): void => {
    const at = Math.max(t, skipped)
    const d = still ? { orbit: 0, bob: 0 } : drift(t)
    camera.position.set(
      Math.sin(d.orbit) * distance,
      d.bob * distance,
      Math.cos(d.orbit) * distance
    )
    camera.lookAt(0, 0, 0)
    // Eased out, as a hand winds a kitchen timer and lets it settle.
    const k = ease(at, SWEEP_FROM, SWEEP_TO)
    const turn = fraction * (1 - Math.pow(1 - k, 2))
    sweep.value = turn
    capAt(0, 0)
    capAt(1, turn)
    caps.count = turn > 0 ? 2 : 0
    const a = turn * Math.PI * 2
    tip.position.set(Math.sin(a) * RADIUS, Math.cos(a) * RADIUS, TUBE * 1.5)
    tipStrength.value = turn > 0 ? 0.35 + 0.65 * (1 - ease(at, SWEEP_TO, SWEEP_TO + 900)) : 0
    // The metal catches the light as the dial turns a little toward you.
    dial.rotation.y = 0.38 + (still ? 0 : 0.12 * Math.sin(t * 0.00035))
    ctx.renderer.render(scene, camera)
  }

  return {
    introMs: 0,
    frame: (t) => draw(t, false),
    still: () => draw(SWEEP_TO, true),
    skipIntro: () => {
      skipped = SWEEP_TO
    },
    resize: (width, height) => {
      frame(camera, width, height, ctx.textBox)
      calm.resolution.value = [width * pixelRatio, height * pixelRatio]
    },
    dispose: () => {
      disposeAll(scene)
      environment.dispose()
    }
  }
}

export default timer
