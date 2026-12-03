/**
 * The peak slide: a harbour sky moving through one day. The sky across the
 * frame is the clock - each hour's light is how much app-timed work started
 * in it - and the day scrolls past once before it stops with the sun parked
 * over the peak two hours, its light broken across the water.
 *
 * The nod is Monet's *Impression, Sunrise* (1872): blue-grey mist in loose
 * strokes, a low sun and its reflection in dashes, two small dark boats.
 * Monet's orange sun is the hero's gold here, the one gold thing in it -
 * or, when the peak hours are at night, a pale gold moon over a darker sea.
 *
 * The sun (or moon) rises from behind the horizon on a slow eased arc while
 * the camera holds still, brightening as it clears; then the drift begins.
 *
 * Clock times exist only for app-recorded rows, so this reads `dayLight`,
 * which reads those alone. Two draw calls: the sky and the water.
 */
import { Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three'
import { dayLight, peakAtNight } from '@shared/wrappedScenes/peak'
import { HAZE, HERO_GLOW, HERO_GOLD } from '../look'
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
  shaderColor
} from '../kitC'

/** How many hours of the day the frame's width holds. */
const HOURS_ACROSS = 20
/** The sun or moon rises from behind the horizon on a slow arc, the camera held still. */
const RISE_FROM = 300
const RISE_TO = 5600
const SCROLL_MS = RISE_TO
/** After the rise, the house drift eases in over this long. */
const SETTLED = RISE_TO + 1600

/** The hour-light lookup and the strokes, shared by sky and water. */
const DAY_GLSL = /* glsl */ `
uniform float light[24];
uniform float centreHour;
uniform float sunU;
uniform vec2 sun; // screen position of the sun, 0-1
uniform float horizon;
uniform float time;
uniform vec3 haze;
uniform vec3 gold;
uniform vec3 glow;
uniform float night;
uniform float lift; // 0 below the horizon, 1 once clear of it
float hourLight(float hour) {
  // Each hour's light sits at its middle and blends to the next.
  float x = mod(hour - 0.5, 24.0);
  float i = floor(x);
  float f = smoothstep(0.0, 1.0, x - i);
  int a = int(i);
  int b = int(mod(i + 1.0, 24.0));
  return mix(light[a], light[b], f);
}
float hourAt(float u) {
  return centreHour + (u - sunU) * ${HOURS_ACROSS.toFixed(1)};
}
// Loose dabs: noise stretched along the stroke, a colour shift per dab.
float strokes(vec2 p, float angle, vec2 stretch) {
  float c = cos(angle); float s = sin(angle);
  vec2 q = mat2(c, -s, s, c) * p;
  return noise(q * stretch) * 0.65 + noise(q * stretch * 2.3 + 7.0) * 0.35;
}
`

const peak: SceneFactory = (ctx) => {
  const day = dayLight(ctx.rows)
  const most = Math.max(...day.perHour, 1e-6)
  // A square root, so an hour with a little work still shows a little light.
  const light = day.perHour.map((h) => Math.sqrt(h / most))
  const peakCentre = day.peakStart + 1

  const scene = hazeScene(160)
  const camera = houseCamera(ctx.width, ctx.height, ctx.textBox)
  const pixelRatio = ctx.renderer.getPixelRatio()
  const calm = calmUniforms(ctx.width, ctx.height, ctx.textBox, pixelRatio)
  const free = freeArea(ctx.textBox)
  const shared = {
    ...calm,
    light: { value: light },
    centreHour: { value: peakCentre },
    sunU: { value: free.x },
    sun: { value: [free.x, 0.6] },
    horizon: { value: 0.42 },
    time: { value: 0 },
    haze: { value: shaderColor(HAZE) },
    gold: { value: shaderColor(HERO_GOLD) },
    glow: { value: shaderColor(HERO_GLOW) },
    night: { value: peakAtNight(day.peakStart) ? 1 : 0 },
    lift: { value: 0 }
  }

  const sky = backdrop(
    /* glsl */ `
    precision highp float;
    varying vec2 vUv;
    ${GLSL_NOISE}
    ${DAY_GLSL}
    void main() {
      float q = calm();
      vec2 s = vUv;
      float aspect = resolution.x / resolution.y;
      float l = hourLight(hourAt(s.x));
      float h = clamp((s.y - horizon) / (1.0 - horizon), 0.0, 1.0);
      // Monet's mist: blue-grey low down, deepening to the night above.
      vec3 mist = vec3(0.24, 0.31, 0.37) * (1.0 - 0.35 * night);
      vec3 lit = mix(vec3(0.62, 0.56, 0.64), vec3(0.42, 0.44, 0.56), night);
      vec3 c = mix(mist, haze, smoothstep(0.05, 0.95, h));
      c = mix(c, lit, l * (1.0 - smoothstep(0.0, 0.8, h)) * 0.85);
      // Loose diagonal strokes over the whole sky, drifting a little.
      vec2 p = vec2(s.x * aspect, s.y) * 3.0 + vec2(time * 0.000012, 0.0);
      float b = strokes(p, 0.35, vec2(2.0, 11.0));
      c *= 0.86 + 0.28 * b;
      c += (fbm(p * vec2(1.5, 5.0)) - 0.5) * 0.08;
      // Harbour masts, faint, along the horizon away from the sun.
      float mx = s.x * aspect * 40.0;
      float mast = step(0.86, hash(vec2(floor(mx), 3.0))) * step(fract(mx), 0.12);
      float far = abs(s.x - sun.x) * aspect;
      c = mix(c, mist * 0.55, mast * step(s.y, horizon + 0.07 * hash(vec2(floor(mx), 9.0)) + 0.02) * smoothstep(0.12, 0.3, far) * 0.6);
      // The sun, and its warmth on the mist.
      vec2 d = (s - sun) * vec2(aspect, 1.0);
      float r = length(d);
      float edge = 0.045 + 0.006 * (noise(vec2(atan(d.y, d.x) * 3.0, time * 0.0004)) - 0.5);
      c += glow * mix(exp(-r * 9.0) * 0.35, exp(-r * 16.0) * 0.22, night) * lift;
      // At night: a moon, pale gold and mottled, with a faint halo round it.
      c += glow * night * lift * 0.07 * exp(-pow((r - 0.14) / 0.025, 2.0));
      float mare = smoothstep(0.45, 0.7, fbm(d * 38.0 + 4.0));
      vec3 disc = mix(gold, glow * (0.92 - 0.16 * mare), night);
      float size = edge * (1.0 - 0.18 * night);
      c = mix(c, disc * (0.5 + 0.5 * lift), smoothstep(size + 0.004, size - 0.004, r));
      c = mix(c, c * 0.38, q);
      c = mix(haze, c, smoothstep(-0.02, 0.0, s.y - horizon));
      gl_FragColor = vec4(c, 1.0);
    }
  `,
    shared
  )
  scene.add(sky)

  const water = new Mesh(
    new PlaneGeometry(500, 200),
    new ShaderMaterial({
      uniforms: shared,
      vertexShader: /* glsl */ `
        varying vec3 vW;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec3 vW;
        ${GLSL_NOISE}
        ${DAY_GLSL}
        float boat(vec2 s, vec2 at, float size, float aspect) {
          vec2 d = (s - at) * vec2(aspect, 1.0) / size;
          float hull = step(length(d * vec2(0.55, 2.4)), 1.0) * step(d.y, 0.05);
          float figure = step(abs(d.x + 0.25), 0.11) * step(0.0, d.y) * step(d.y, 1.05);
          return max(hull, figure);
        }
        void main() {
          float q = calm();
          vec2 s = gl_FragCoord.xy / resolution;
          float aspect = resolution.x / resolution.y;
          float depth = clamp((horizon - s.y) / horizon, 0.0, 1.0);
          float l = hourLight(hourAt(s.x));
          vec3 c = mix(vec3(0.2, 0.27, 0.33), vec3(0.05, 0.07, 0.09), pow(depth, 0.6));
          c = mix(c, vec3(0.5, 0.46, 0.55), l * (1.0 - depth) * 0.55);
          c *= 1.0 - 0.3 * night;
          // Horizontal dabs, thinner with distance as the plane recedes.
          float b = strokes(vW.xz * vec2(0.35, 2.2) + vec2(time * 0.00006, 0.0), 0.0, vec2(1.0, 1.0));
          c *= 0.78 + 0.44 * b;
          // The sun's road: broken gold dashes under it, shimmering.
          float dx = (s.x - sun.x) * aspect;
          float road = exp(-dx * dx / (0.0016 + 0.02 * depth * depth));
          // Finer near the viewer, where a world-space dash would be a blob.
          float dash = step(0.58, noise(vec2(vW.x * (1.4 + 6.0 * depth), vW.z * (3.2 + 20.0 * depth) + time * 0.0005 * (1.0 - q))));
          c = mix(c, mix(mix(glow, gold, 0.5), glow, night), road * dash * (1.0 - depth * 0.6) * (0.9 - 0.25 * night) * lift);
          // Two rowboats, dark, the nearer one larger; their reflections below.
          float boats = max(
            boat(s, vec2(sun.x - 0.11, horizon - 0.11), 0.026, aspect),
            boat(s, vec2(sun.x + 0.17, horizon - 0.05), 0.014, aspect)
          );
          c = mix(c, vec3(0.03, 0.04, 0.05), boats * 0.92);
          c = mix(c, c * 0.38, q);
          gl_FragColor = vec4(c, 1.0);
        }
      `
    })
  )
  water.rotation.x = -Math.PI / 2
  water.position.z = -80
  scene.add(water)

  let skipped = 0
  let holdFrom = RISE_TO
  let lastT = 0
  const distance = 14 / Math.pow(free.scale, 0.5)
  const probe = new Vector3()

  const draw = (t: number, still: boolean): void => {
    const at = Math.max(t, skipped)
    lastT = t
    // The camera holds still while the sun or moon rises, then drifts.
    const hold = still ? 0 : ease(t, holdFrom, holdFrom + SETTLED - RISE_TO)
    const sway = drift(t)
    const d = { orbit: sway.orbit * hold, bob: sway.bob * hold }
    camera.position.set(Math.sin(d.orbit) * distance, 2.4 + d.bob * 40, distance)
    camera.lookAt(Math.sin(d.orbit) * distance, 4.2, -100)
    camera.updateMatrixWorld()
    probe.set(camera.position.x, 0, -2000).project(camera)
    const horizon = probe.y * 0.5 + 0.5
    shared.horizon.value = horizon
    // The day scrolls past once, slowing to a stop with the peak under the sun (or moon).
    const scroll = ease(at, 0, SCROLL_MS)
    shared.centreHour.value = peakCentre - 20 * (1 - scroll) + d.orbit * 6
    // From fully below the horizon, up a slow arc that leans in from the left.
    const rise = ease(at, RISE_FROM, RISE_TO)
    const height = -0.07 + 0.24 * rise
    shared.sun.value = [free.x - 0.05 * (1 - rise) * (1 - rise), horizon + height]
    // Brightening as it clears: dim while the disc is still cut by the horizon.
    shared.lift.value = Math.min(1, Math.max(0, (height + 0.045) / 0.15))
    shared.time.value = still ? 0 : t
    ctx.renderer.render(scene, camera)
  }

  return {
    introMs: 0,
    frame: (t) => draw(t, false),
    still: () => draw(SETTLED, true),
    skipIntro: () => {
      skipped = SETTLED
      // A skip lands the sun at once; the drift still eases in from here.
      holdFrom = Math.min(holdFrom, lastT)
    },
    resize: (width, height) => {
      frame(camera, width, height, ctx.textBox)
      calm.resolution.value = [width * pixelRatio, height * pixelRatio]
    },
    dispose: () => disposeAll(scene)
  }
}

export default peak
