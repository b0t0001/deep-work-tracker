/**
 * The course slide: one stack of pages per course, as tall as its hours,
 * drawn in ink on a dark table, their top pages turning over. The top
 * course's pages unroll in front of them as a handscroll in gold mounts,
 * painted with a river town in ink.
 *
 * The nod is Zhang Zeduan's *Along the River During the Qingming Festival*:
 * a long scroll read right to left, a river winding through it, roofs along
 * the banks, an arched bridge, boats - an ink sketch, never a copy.
 *
 * Arrives by the ink transition. Five draw calls: backdrop, table, pages,
 * scroll, rollers.
 */
import {
  CylinderGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  BoxGeometry,
  Vector3
} from 'three'
import { courseStacks } from '@shared/wrappedScenes/course'
import { FOG, HAZE, HERO_GLOW, HERO_GOLD } from '../look'
import type { SceneFactory } from '../scene'
import {
  GLSL_NOISE,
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

export const transitionIn = 'ink'

const DEPTH = 60
const SHEET = 0.075
const MAX_SHEETS = 64
const TALLEST = 3.2
const SCROLL_LENGTH = 16
const SCROLL_WIDTH = 2.8
const UNROLL_FROM = 700
const UNROLL_TO = 3600
const FLIP_EVERY = 3600
const FLIP_MS = 1100

const course: SceneFactory = (ctx) => {
  const stacks = courseStacks(ctx.rows)
  const most = Math.max(...stacks.map((s) => s.hours), 1e-6)
  const scene = hazeScene(DEPTH)
  const camera = houseCamera(ctx.width, ctx.height, ctx.textBox)
  const pixelRatio = ctx.renderer.getPixelRatio()
  const calm = calmUniforms(ctx.width, ctx.height, ctx.textBox, pixelRatio)
  const time = { value: 0 }
  const fog = {
    haze: { value: shaderColor(HAZE) },
    fogRange: { value: [FOG.near * DEPTH, FOG.far * DEPTH] }
  }
  const fogGlsl = /* glsl */ `
    uniform vec3 haze; uniform vec2 fogRange;
    vec3 fogged(vec3 c, float d) { return mix(c, haze, smoothstep(fogRange.x, fogRange.y, d)); }
  `

  /* ---------------- a misty ink landscape far behind -------------------- */
  scene.add(
    backdrop(
      /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      uniform vec3 haze;
      ${GLSL_NOISE}
      void main() {
        float aspect = resolution.x / resolution.y;
        vec3 c = haze;
        // Three ridges of wash, paler with distance, as mist would leave them.
        for (int i = 0; i < 3; i++) {
          float k = float(i);
          float ridge = 0.5 + 0.12 * k + 0.12 * fbm(vec2(vUv.x * aspect * (1.4 - 0.3 * k) + k * 5.0, k));
          float body = smoothstep(ridge + 0.004, ridge - 0.004, vUv.y);
          float mist = smoothstep(ridge - 0.25, ridge, vUv.y);
          c = mix(c, vec3(0.10 + 0.035 * (2.0 - k)), body * (0.35 + 0.65 * mist) * 0.9);
        }
        c = mix(c, haze, calm() * 0.6);
        gl_FragColor = vec4(c, 1.0);
      }
    `,
      { ...calm, haze: fog.haze }
    )
  )

  /* ---------------- the table ------------------------------------------ */
  const table = new Mesh(
    new PlaneGeometry(DEPTH * 3, DEPTH * 2),
    new ShaderMaterial({
      uniforms: { ...fog },
      vertexShader: /* glsl */ `
        varying vec3 vW;
        void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec3 vW;
        ${fogGlsl}
        void main() {
          // Dark lacquer, a faint lift where the light falls.
          vec3 c = vec3(0.045, 0.04, 0.038) + 0.07 * exp(-dot(vW.xz, vW.xz) * 0.012);
          gl_FragColor = vec4(fogged(c, distance(vW, cameraPosition)), 1.0);
        }
      `
    })
  )
  table.rotation.x = -Math.PI / 2
  scene.add(table)

  /* ---------------- the stacks ------------------------------------------ */
  // Top course in the middle, the rest alternating outward by rank.
  const slotX = (rank: number): number =>
    rank === 0 ? 0 : (rank % 2 === 1 ? -1 : 1) * Math.ceil(rank / 2) * 2.6
  const sheetsOf = stacks.map((s) =>
    Math.max(2, Math.min(MAX_SHEETS, Math.round((0.25 + TALLEST * (s.hours / most)) / SHEET)))
  )
  const count = sheetsOf.reduce((a, b) => a + b, 0)
  const pageGeometry = new BoxGeometry(1.7, SHEET * 0.82, 2.2)
  const pages = new InstancedMesh(
    pageGeometry,
    new ShaderMaterial({
      uniforms: { ...fog, ...calm },
      vertexShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vN; varying vec3 vW;
        void main() {
          vUv = uv;
          vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
          vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv; varying vec3 vN; varying vec3 vW;
        ${fogGlsl}
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        void main() {
          vec3 n = normalize(vN);
          float lit = 0.55 + 0.45 * max(dot(n, normalize(vec3(-0.4, 0.9, 0.5))), 0.0);
          vec3 paper = vec3(0.80, 0.76, 0.66) * lit;
          // An ink outline round every face, its weight wavering like a brush.
          vec2 e = min(vUv, 1.0 - vUv);
          float wob = 0.035 + 0.025 * hash(floor(vW.xz * 3.0) + floor(vW.y * 20.0));
          float ink = 1.0 - smoothstep(wob * 0.6, wob, min(e.x, e.y));
          // On the top face, a few lines of writing.
          float lines = step(0.5, n.y) * step(0.2, vUv.x) * step(vUv.x, 0.8) * step(0.18, vUv.y) * step(vUv.y, 0.82)
            * step(0.55, fract(vUv.y * 9.0)) * step(0.35, hash(vec2(floor(vUv.y * 9.0), floor(vUv.x * 7.0) + floor(vW.y * 40.0))));
          vec3 c = mix(paper, vec3(0.07, 0.07, 0.08), max(ink, lines * 0.55));
          gl_FragColor = vec4(fogged(c, distance(vW, cameraPosition)), 1.0);
        }
      `
    }),
    Math.max(1, count)
  )
  pages.count = count
  const firstSheet: number[] = []
  const m = new Matrix4()
  const q = new Quaternion()
  const up = new Vector3(0, 1, 0)
  const one = new Vector3(1, 1, 1)
  let index = 0
  stacks.forEach((_, rank) => {
    firstSheet.push(index)
    for (let k = 0; k < sheetsOf[rank]; k += 1) {
      // A hand-stacked pile: each sheet a little off square.
      const j = Math.sin((rank * 97 + k) * 12.9898) * 43758.5453
      const r = j - Math.floor(j)
      q.setFromAxisAngle(up, (r - 0.5) * 0.05)
      m.compose(new Vector3(slotX(rank) + (r - 0.5) * 0.04, SHEET * (k + 0.5), -1.6), q, one)
      pages.setMatrixAt(index, m)
      index += 1
    }
  })
  scene.add(pages)

  // The top sheet of each stack turns over now and then, about its left edge.
  const turnTop = (t: number, still: boolean): void => {
    stacks.forEach((_, rank) => {
      const i = firstSheet[rank] + sheetsOf[rank] - 1
      const phase = still ? 0 : (t + rank * 1300) % FLIP_EVERY
      // Lifted at its right edge and laid back down, as a hand riffles a pile.
      const turn = Math.sin(ease(phase, 0, FLIP_MS) * Math.PI) * 1.2
      const x0 = slotX(rank) - 0.85
      const top = SHEET * (sheetsOf[rank] - 0.5)
      q.setFromAxisAngle(new Vector3(0, 0, 1), turn)
      const offset = new Vector3(0.85, 0, 0).applyQuaternion(q)
      m.compose(new Vector3(x0 + offset.x, top + offset.y + Math.sin(turn) * 0.15, -1.6), q, one)
      pages.setMatrixAt(i, m)
    })
    pages.instanceMatrix.needsUpdate = true
  }

  /* ---------------- the handscroll ------------------------------------- */
  const unrolled = { value: 0 }
  const seal = spectrumAt(ctx.palette.spectrum, 0, '#b8474a').convertLinearToSRGB()
  const scroll = new Mesh(
    new PlaneGeometry(SCROLL_LENGTH, SCROLL_WIDTH),
    new ShaderMaterial({
      uniforms: {
        ...fog,
        ...calm,
        time,
        unrolled,
        gold: { value: shaderColor(HERO_GOLD) },
        seal: { value: seal },
        aspect: { value: SCROLL_LENGTH / SCROLL_WIDTH }
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vW;
        void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv; varying vec3 vW;
        uniform float unrolled; uniform vec3 gold; uniform vec3 seal; uniform float aspect;
        ${GLSL_NOISE}
        ${fogGlsl}
        float line(float d, float w) { return 1.0 - smoothstep(w * 0.5, w, abs(d)); }
        void main() {
          // Read right to left: x is how far along the scroll from its start.
          float x = 1.0 - vUv.x;
          if (x > unrolled) discard;
          float y = vUv.y;
          vec2 p = vec2(x * aspect, y);
          vec3 c = vec3(0.84, 0.80, 0.69);
          c *= 0.94 + 0.08 * fbm(p * vec2(1.5, 6.0));
          float ink = 0.0;
          // Distant hills in a pale wash along the top.
          float ridge = 0.74 + 0.1 * fbm(vec2(p.x * 1.3, 2.0));
          ink = max(ink, smoothstep(ridge, ridge + 0.02, y) * (1.0 - smoothstep(0.86, 0.9, y)) * 0.22);
          // The river, winding the length of the scroll, with ripple strokes.
          float river = 0.42 + 0.1 * sin(p.x * 0.55) + 0.04 * sin(p.x * 1.7 + 1.0);
          float inRiver = 1.0 - smoothstep(0.075, 0.085, abs(y - river));
          ink = max(ink, inRiver * (0.12 + 0.12 * fbm(p * vec2(1.0, 4.0))));
          ink = max(ink, inRiver * line(fract(p.x * 1.6 + y * 3.0 + noise(p * 4.0)) - 0.5, 0.06) * 0.35 * step(0.5, noise(p * vec2(2.0, 9.0))));
          ink = max(ink, line(y - river - 0.085, 0.012) * 0.8);
          ink = max(ink, line(y - river + 0.085, 0.012) * 0.8);
          // Roofs along both banks: low gables, packed like a market street.
          for (int side = 0; side < 2; side++) {
            float s = float(side) * 2.0 - 1.0;
            float cell = floor(p.x * 2.2 + float(side) * 0.5);
            float fx = fract(p.x * 2.2 + float(side) * 0.5);
            float has = step(0.4, hash(vec2(cell, float(side))));
            float base = river + s * 0.12 + (s > 0.0 ? 0.0 : -0.11);
            float h = 0.05 + 0.035 * hash(vec2(cell, 5.0 + float(side)));
            float span = step(0.12, fx) * step(fx, 0.88);
            // An upturned eave: a brush line that lifts at both ends.
            float eaveY = base + h + 0.05 * pow(abs(fx - 0.5) * 2.0, 3.0);
            float eave = line(y - eaveY, 0.014) * span;
            float wall = step(base, y) * step(y, base + h) * step(0.2, fx) * step(fx, 0.8);
            float posts = wall * (line(fx - 0.24, 0.02) + line(fx - 0.76, 0.02));
            ink = max(ink, has * max(max(eave, posts * 0.8), wall * 0.12));
          }
          // The arched bridge, where the river is busiest.
          vec2 b = p - vec2(aspect * 0.52, river - 0.02);
          ink = max(ink, line(length(b * vec2(0.55, 1.0)) - 0.13, 0.016) * step(-0.02, b.y));
          // Boats and little figures: dots of ink on the water and the banks.
          ink = max(ink, inRiver * step(0.995, hash(floor(p * vec2(4.0, 40.0)))) * 0.9);
          // Willows: soft dark blots between the houses.
          ink = max(ink, smoothstep(0.62, 0.78, fbm(p * vec2(2.2, 7.0) + 9.0)) * 0.55 * step(0.2, y) * step(y, 0.72));
          // A column of title at the start, and the seal beside it.
          float title = step(0.025, x) * step(x, 0.032) * step(0.3, y) * step(y, 0.78) * step(0.35, fract(y * 14.0));
          ink = max(ink, title * 0.9);
          vec3 col = mix(c, vec3(0.06, 0.06, 0.07), ink);
          float stamp = step(abs(x - 0.05) * aspect, 0.06) * step(abs(y - 0.3), 0.06);
          col = mix(col, seal * 0.85, stamp * (0.7 + 0.3 * noise(p * 60.0)));
          // Gold silk mounting along both long edges.
          float mount = step(y, 0.09) + step(0.91, y);
          vec3 silk = gold * (0.75 + 0.25 * step(0.5, fract((p.x + y) * 6.0)) * step(0.5, fract((p.x - y) * 6.0)));
          col = mix(col, silk, min(mount, 1.0));
          col = mix(col, col * 0.4, calm());
          gl_FragColor = vec4(fogged(col, distance(vW, cameraPosition)), 1.0);
        }
      `
    })
  )
  scroll.rotation.x = -Math.PI / 2
  scroll.position.set(0, 0.02, 2.3)
  scene.add(scroll)

  // Two gold rollers: the stick it starts from, and the roll still to unroll.
  const rollerGeometry = new CylinderGeometry(0.2, 0.2, SCROLL_WIDTH + 0.4, 24)
  rollerGeometry.rotateX(Math.PI / 2)
  const rollers = new InstancedMesh(
    rollerGeometry,
    new ShaderMaterial({
      uniforms: {
        gold: { value: shaderColor(HERO_GOLD) },
        glow: { value: shaderColor(HERO_GLOW) },
        ...fog
      },
      vertexShader: /* glsl */ `
        varying vec3 vN; varying vec3 vW;
        void main() {
          vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
          vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec3 vN; varying vec3 vW;
        uniform vec3 gold; uniform vec3 glow;
        ${fogGlsl}
        void main() {
          vec3 n = normalize(vN);
          vec3 v = normalize(cameraPosition - vW);
          float d = max(dot(n, normalize(vec3(-0.3, 1.0, 0.6))), 0.0);
          float spec = pow(max(dot(reflect(-v, n), normalize(vec3(-0.3, 1.0, 0.6))), 0.0), 24.0);
          vec3 c = gold * (0.35 + 0.65 * d) + glow * spec * 0.8;
          gl_FragColor = vec4(fogged(c, distance(vW, cameraPosition)), 1.0);
        }
      `
    }),
    2
  )
  const startX = SCROLL_LENGTH / 2
  m.compose(new Vector3(startX + 0.15, 0.2, 2.3), new Quaternion(), new Vector3(0.7, 1, 0.7))
  rollers.setMatrixAt(0, m)
  scene.add(rollers)

  /* ---------------- frame --------------------------------------------- */
  let skipped = 0
  // Where the text leaves only a narrow column, the table is seen from its
  // right-hand end, so the scroll recedes from its start into the distance
  // rather than running out of the frame.
  const free = freeArea(ctx.textBox)
  const freeWide =
    (free.x === 0.5 ? 1 : 2 * Math.min(free.x, 1 - free.x)) * (ctx.width / ctx.height)
  const turn = freeWide < 1.4 ? 0.85 : 0
  const distance = (turn > 0 ? 17 : 13) / Math.pow(free.scale, 0.5)
  const roll = new Quaternion()
  const draw = (t: number, still: boolean): void => {
    const at = Math.max(t, skipped)
    time.value = still ? 0 : t
    const d = still ? { orbit: 0, bob: 0 } : drift(t)
    camera.position.set(
      Math.sin(turn + d.orbit) * distance,
      distance * (0.42 + d.bob),
      Math.cos(turn + d.orbit) * distance + 1
    )
    camera.lookAt(turn > 0 ? 3.5 : 0, 0.9, 0.8)
    const u = ease(at, UNROLL_FROM, UNROLL_TO)
    unrolled.value = u
    // The roll travels left, turning as it goes.
    const x = startX - u * SCROLL_LENGTH
    roll.setFromAxisAngle(new Vector3(0, 0, 1), (u * SCROLL_LENGTH) / 0.2)
    const radius = 1 - 0.45 * u
    m.compose(
      new Vector3(x - 0.2 * radius, 0.2 * radius, 2.3),
      roll,
      new Vector3(radius, 1, radius)
    )
    rollers.setMatrixAt(1, m)
    rollers.instanceMatrix.needsUpdate = true
    turnTop(at - UNROLL_TO, still)
    ctx.renderer.render(scene, camera)
  }

  return {
    introMs: 0,
    frame: (t) => draw(t, false),
    still: () => draw(UNROLL_TO + 500, true),
    skipIntro: () => {
      skipped = UNROLL_TO
    },
    resize: (width, height) => {
      frame(camera, width, height, ctx.textBox)
      calm.resolution.value = [width * pixelRatio, height * pixelRatio]
    },
    dispose: () => disposeAll(scene)
  }
}

export default course
