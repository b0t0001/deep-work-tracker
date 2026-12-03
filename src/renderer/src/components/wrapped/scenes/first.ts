/**
 * The first session of the year: fireworks over dark water, every year.
 *
 * A nod to Whistler's *Nocturne in Black and Gold: The Falling Rocket*: smoky
 * near-black, the bursts doubled in the river, faint lanterns on the far shore,
 * and one rocket in gold - the first, the session the slide is about. Gold is
 * the house's hero colour (`look.ts`), so no other shell uses it.
 *
 * It opens with a drone shot (see the fireworks design, "The opening shot"):
 * the camera chases the first shell up from close behind, the shell bursts
 * around it, and it pulls back and arcs round to the wide shot. Only then do
 * the other shells launch, and the slide's text waits for it (`introMs`).
 *
 * Every spark is placed by the vertex shader from the time alone - launch,
 * rise, burst, drag, gravity, trail - so a frame costs the CPU the camera and
 * a handful of uniforms. Five draws: water, reflection, smoke, sparks, embers.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Mesh,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  Vector3
} from 'three'
import type { SceneFactory } from '../scene'
import { HERO_GLOW, HERO_GOLD } from '../look'
import { aim, drift as houseDrift, HASH, hashSeed, openX, rng, smooth, stage } from '../sceneKitA'

const INTRO_MS = 2200
/** The first shell's rise: the chase. */
const CHASE_S = 1.2
const SHOW_START_S = INTRO_MS / 1000
/** The show repeats on this cycle; every shell is out before its slot comes round. */
const CYCLE_S = 10
const SHOW_SHELLS = 18
const SPARKS = 200
const HERO_SPARKS = 380
const TRAIL = 10
const TRAIL_DT = 0.02
const ROCKET_TRAIL = 30
const UP = new Vector3(0, 1, 0)

/** Spark kinds. */
const PEONY = 0
const RING = 1
const WILLOW = 2

interface Shell {
  launch: number
  rise: number
  show: boolean
  kind: number
  from: Vector3
  apex: Vector3
  speed: number
  drag: number
  gravity: number
  life: number
  colours: Color[]
}

const SPARK_VERT = `
${HASH}
attribute vec4 shell;   // launch, rise, show (0/1), kind
attribute vec3 from;
attribute vec3 apex;
attribute vec3 dir;
attribute vec4 phys;    // speed, drag, gravity, life
attribute vec4 meta;    // trail index, role (0 spark, 1 rocket), seed, unused
attribute vec3 color;
uniform float uTime;
uniform float uShowStart;
uniform float uScale;
uniform float uMirror;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float tl = uTime - shell.x;
  if (shell.z > 0.5) {
    float since = uTime - uShowStart - shell.x;
    tl = since < 0.0 ? -1.0 : mod(since, ${CYCLE_S.toFixed(1)});
  }
  float j = meta.x;
  vec3 p = vec3(0.0, -100.0, 0.0);
  float alpha = 0.0;
  float size = 0.0;
  vec3 col = color;
  if (meta.y > 0.5) {
    // The rocket going up: a short warm trail behind a bright head.
    float s = tl - j * 0.009;
    if (s >= 0.0 && s <= shell.y && tl < shell.y + 0.08) {
      float k = s / shell.y;
      float e = 1.0 - (1.0 - k) * (1.0 - k);
      p = mix(from, apex, e);
      p.x += sin(s * 23.0 + meta.z * 9.0) * 0.06 * (1.0 - k);
      alpha = (1.0 - j / ${ROCKET_TRAIL.toFixed(1)}) * (j < 0.5 ? 1.0 : 0.55);
      size = j < 0.5 ? 0.34 : 0.2 * (1.0 - j / ${ROCKET_TRAIL.toFixed(1)}) + 0.06;
      col = mix(vec3(0.95, 0.9, 0.84), vec3(1.0), j < 0.5 ? 0.8 : 0.0);
    }
  } else {
    float tau = tl - shell.y - j * ${TRAIL_DT.toFixed(3)};
    float life = phys.w;
    if (tl >= shell.y && tau >= 0.0 && tau < life) {
      float k = phys.y;
      float e = (1.0 - exp(-k * tau)) / k;
      p = apex + dir * phys.x * e + vec3(0.0, -phys.z, 0.0) * (tau - e) / k;
      float fade = 1.0 - smoothstep(life * 0.5, life, tau);
      float trail = pow(1.0 - j / ${TRAIL.toFixed(1)}, 1.6);
      alpha = fade * trail;
      // White-hot at the burst, settling into its colour.
      col = mix(vec3(1.0, 0.97, 0.9), color, smoothstep(0.0, 0.14, tau));
      if (shell.w > 1.5) {
        // Willow embers crackle as they die.
        float flick = step(0.45, hash11(meta.z * 31.0 + floor(tau * 18.0)));
        alpha *= mix(1.0, flick, smoothstep(life * 0.45, life * 0.75, tau));
      }
      alpha *= 1.0 + 0.8 * exp(-tau * 14.0);
      size = (j < 0.5 ? 0.28 : 0.21 * (1.0 - 0.6 * j / ${TRAIL.toFixed(1)})) * (1.0 + 0.4 * exp(-tau * 10.0));
    }
  }
  if (p.y < 0.0) alpha = 0.0;
  if (uMirror < 0.0) {
    // The river: upside down, faint, and shivering.
    p.x += sin(p.y * 2.7 + uTime * 2.1) * 0.18;
    p.y = -p.y;
    alpha *= 0.2;
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = max(0.3, -mv.z);
  alpha *= 1.0 - 0.6 * smoothstep(30.0, 70.0, depth);
  vColor = col;
  vAlpha = alpha;
  float px = size * uScale / depth;
  // A spark smaller than two pixels keeps its light rather than vanishing.
  vAlpha *= px < 2.0 ? 1.6 : 1.0;
  gl_PointSize = alpha < 0.003 ? 0.0 : clamp(px, 2.0, 26.0);
  gl_Position = projectionMatrix * mv;
}
`

const SOFT_FRAG = `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(q, q);
  if (r2 > 1.0 || vAlpha < 0.003) discard;
  // A hot core and a soft glow, so overlapping sparks add up to a bloom.
  float a = (exp(-r2 * 6.0) + 0.6 * exp(-r2 * 26.0)) * vAlpha;
  gl_FragColor = vec4(vColor, a);
  #include <colorspace_fragment>
}
`

/* Haze, falling sparks and the far shore's lanterns: one buffer, one draw. */
const DRIFT_VERT = `
${HASH}
attribute vec4 drift;   // role (0 smoke, 1 ember, 2 lantern), seed, size, speed
uniform float uTime;
uniform float uScale;
uniform float uFlash;
uniform vec3 uSmoke;
uniform vec3 uWarm;
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
void main() {
  vec3 p = position;
  float seed = drift.y;
  if (drift.x < 0.5) {
    p.x += sin(uTime * 0.05 * drift.w + seed * 6.0) * 2.5 + uTime * 0.12;
    p.y += sin(uTime * 0.04 + seed * 4.0) * 0.8;
    vColor = mix(uSmoke, uWarm, 0.1 + 0.4 * uFlash);
    vAlpha = 0.022 + 0.05 * uFlash;
    vSoft = 1.0;
  } else if (drift.x < 1.5) {
    // Sparks drifting down through the dark.
    float fall = mod(uTime * drift.w + seed * 20.0, 20.0);
    p.y = 19.0 - fall;
    p.x += sin(uTime * 0.6 + seed * 11.0) * 0.5;
    vColor = uWarm;
    vAlpha = (0.25 + 0.65 * hash11(seed * 7.0 + floor(uTime * 9.0))) * smoothstep(0.0, 2.0, p.y) * smoothstep(19.0, 16.0, p.y);
    vSoft = 0.0;
  } else {
    vColor = uWarm;
    vAlpha = 0.3 + 0.25 * sin(uTime * 2.0 + seed * 30.0);
    vSoft = 0.0;
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = max(0.3, -mv.z);
  gl_PointSize = clamp(drift.z * uScale / depth, 1.0, 260.0);
  gl_Position = projectionMatrix * mv;
}
`
const DRIFT_FRAG = `
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  float a = vSoft > 0.5 ? (1.0 - r2) * (1.0 - r2) : exp(-r2 * 5.0);
  gl_FragColor = vec4(vColor, a * vAlpha);
  #include <colorspace_fragment>
}
`

const WATER_VERT = `
varying float vDepth;
varying vec3 vWorld;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDepth = -mv.z;
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * mv;
}
`
const WATER_FRAG = `
uniform vec3 uWater;
uniform vec3 uBg;
uniform float uTime;
varying float vDepth;
varying vec3 vWorld;
void main() {
  float ripple = 0.5 + 0.5 * sin(vWorld.z * 1.7 + sin(vWorld.x * 0.4) + uTime * 0.8);
  vec3 c = uWater * (0.9 + 0.12 * ripple);
  gl_FragColor = vec4(mix(c, uBg, smoothstep(25.0, 120.0, vDepth)), 1.0);
  #include <colorspace_fragment>
}
`

const factory: SceneFactory = (context) => {
  const s = stage(context, 0.86)
  const { bg, hues } = s.tones
  const random = rng(hashSeed(`first ${context.year}`))
  const box = context.textBox
  /** The open side: the show happens away from the text. */
  const side = (box.left + box.right) / 2 < 0.5 ? 1 : -1
  const gold = new Color(HERO_GOLD)
  const glow = new Color(HERO_GLOW)
  /** Silver for the willows and the drift: the night's other light, never gold. */
  const silver = new Color('#d9e0e8')
  const warm = new Color('#e9e1d3')
  const pick = (): Color => hues[Math.floor(random() * hues.length)]

  const shells: Shell[] = [
    {
      launch: 0,
      rise: CHASE_S,
      show: false,
      kind: PEONY,
      from: new Vector3(side * 7, 0, -4),
      apex: new Vector3(side * 8, 14, -6.5),
      speed: 8.5,
      drag: 1.5,
      gravity: 2.6,
      // Long, so its gold is still falling through the show: the Falling Rocket.
      life: 5.2,
      colours: [gold, glow, gold]
    }
  ]
  for (let k = 0; k < SHOW_SHELLS; k++) {
    const kind = random() < 0.4 ? WILLOW : random() < 0.45 ? RING : PEONY
    // Round the wide shot's subject, leaning away from the text; high ones may cross above it.
    const apex = new Vector3(
      side * (7 + (random() - 0.55) * 13),
      11 + random() * 12,
      -15 + random() * 13
    )
    shells.push({
      launch: k * (CYCLE_S / SHOW_SHELLS) * 0.75 + random() * 0.35,
      rise: 0.9 + random() * 0.5,
      show: true,
      kind,
      from: new Vector3(apex.x + (random() - 0.5) * 2, 0, apex.z + (random() - 0.5) * 2),
      apex,
      speed: kind === WILLOW ? 7 + random() * 2 : 10 + random() * 3,
      drag: kind === WILLOW ? 1.1 : 1.4,
      gravity: kind === WILLOW ? 2.6 : 3.4,
      life: kind === WILLOW ? 4.2 : 2.4 + random() * 0.6,
      colours: kind === WILLOW ? [silver] : [pick(), pick()]
    })
  }

  // The sparks and the rockets, every trail point a vertex.
  const n = (HERO_SPARKS + SPARKS * (shells.length - 1)) * TRAIL + shells.length * ROCKET_TRAIL
  const buf = {
    shell: new Float32Array(n * 4),
    from: new Float32Array(n * 3),
    apex: new Float32Array(n * 3),
    dir: new Float32Array(n * 3),
    phys: new Float32Array(n * 4),
    meta: new Float32Array(n * 4),
    color: new Float32Array(n * 3),
    position: new Float32Array(n * 3)
  }
  let v = 0
  const write = (sh: Shell, d: Vector3, c: Color, j: number, role: number, seed: number): void => {
    buf.shell.set([sh.launch, sh.rise, sh.show ? 1 : 0, sh.kind], v * 4)
    buf.from.set([sh.from.x, sh.from.y, sh.from.z], v * 3)
    buf.apex.set([sh.apex.x, sh.apex.y, sh.apex.z], v * 3)
    buf.dir.set([d.x, d.y, d.z], v * 3)
    buf.phys.set([sh.speed, sh.drag, sh.gravity, sh.life], v * 4)
    buf.meta.set([j, role, seed, 0], v * 4)
    buf.color.set([c.r, c.g, c.b], v * 3)
    v++
  }
  const d = new Vector3()
  shells.forEach((sh, i) => {
    const count = i === 0 ? HERO_SPARKS : SPARKS
    // A ring lies in a tilted plane; everything else is a sphere.
    const tilt = new Vector3(random() - 0.5, 1, random() - 0.5).normalize()
    const u = new Vector3(1, 0, 0).cross(tilt).normalize()
    const w = tilt.clone().cross(u)
    for (let k = 0; k < count; k++) {
      if (sh.kind === RING) {
        const a = (k / count) * Math.PI * 2
        d.copy(u)
          .multiplyScalar(Math.cos(a))
          .addScaledVector(w, Math.sin(a))
          .multiplyScalar(0.92 + random() * 0.12)
      } else {
        // Fibonacci sphere, jittered, so the burst is even with no seams.
        const y = 1 - (2 * (k + 0.5)) / count
        const r = Math.sqrt(1 - y * y)
        const a = k * 2.39996
        d.set(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(0.8 + random() * 0.25)
      }
      const c = sh.colours[k % sh.colours.length]
      const seed = random()
      for (let j = 0; j < TRAIL; j++) write(sh, d, c, j, 0, seed)
    }
    for (let j = 0; j < ROCKET_TRAIL; j++) write(sh, d.set(0, 0, 0), warm, j, 1, random())
  })
  const geo = s.track(new BufferGeometry())
  geo.setAttribute('position', new BufferAttribute(buf.position, 3))
  geo.setAttribute('shell', new BufferAttribute(buf.shell, 4))
  geo.setAttribute('from', new BufferAttribute(buf.from, 3))
  geo.setAttribute('apex', new BufferAttribute(buf.apex, 3))
  geo.setAttribute('dir', new BufferAttribute(buf.dir, 3))
  geo.setAttribute('phys', new BufferAttribute(buf.phys, 4))
  geo.setAttribute('meta', new BufferAttribute(buf.meta, 4))
  geo.setAttribute('color', new BufferAttribute(buf.color, 3))

  const uniforms = {
    uTime: { value: 0 },
    uShowStart: { value: SHOW_START_S },
    uScale: { value: s.pointScale() }
  }
  const sparkMat = (mirror: number): ShaderMaterial =>
    s.track(
      new ShaderMaterial({
        vertexShader: SPARK_VERT,
        fragmentShader: SOFT_FRAG,
        uniforms: { ...uniforms, uMirror: { value: mirror } },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending
      })
    )
  const sparks = new Points(geo, sparkMat(1))
  const reflection = new Points(geo, sparkMat(-1))

  // The water: a little lighter and greener than the sky, as the Nocturne's river is.
  const water = new Mesh(
    s.track(new PlaneGeometry(400, 400)),
    s.track(
      new ShaderMaterial({
        vertexShader: WATER_VERT,
        fragmentShader: WATER_FRAG,
        uniforms: {
          uWater: { value: bg.clone().lerp(new Color('#1f3532'), 0.5) },
          uBg: { value: bg.clone() },
          uTime: uniforms.uTime
        },
        depthWrite: false
      })
    )
  )
  water.rotation.x = -Math.PI / 2

  // Smoke, embers and lanterns.
  const SMOKE = 30
  const EMBERS = 240
  const LANTERNS = 34
  const dn = SMOKE + EMBERS + LANTERNS
  const dpos = new Float32Array(dn * 3)
  const drift = new Float32Array(dn * 4)
  for (let i = 0; i < dn; i++) {
    if (i < SMOKE) {
      dpos.set([side * (random() * 24 - 4), 2 + random() * 12, -22 + random() * 16], i * 3)
      drift.set([0, random(), 10 + random() * 8, 0.5 + random()], i * 4)
    } else if (i < SMOKE + EMBERS) {
      dpos.set([side * (random() * 30 - 8), 0, -24 + random() * 26], i * 3)
      drift.set([1, random(), 0.05 + random() * 0.05, 0.5 + random() * 0.8], i * 4)
    } else {
      const k = i - SMOKE - EMBERS
      dpos.set(
        [-30 + (k / LANTERNS) * 70 + random() * 1.5, 0.35 + random() * 0.5, -45 - random() * 6],
        i * 3
      )
      drift.set([2, random(), 0.12 + random() * 0.08, 0], i * 4)
    }
  }
  const dgeo = s.track(new BufferGeometry())
  dgeo.setAttribute('position', new BufferAttribute(dpos, 3))
  dgeo.setAttribute('drift', new BufferAttribute(drift, 4))
  const driftMat = s.track(
    new ShaderMaterial({
      vertexShader: DRIFT_VERT,
      fragmentShader: DRIFT_FRAG,
      uniforms: {
        uTime: uniforms.uTime,
        uScale: uniforms.uScale,
        uFlash: { value: 0 },
        uSmoke: { value: new Color('#3d4446') },
        uWarm: { value: warm }
      },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending
    })
  )
  const haze = new Points(dgeo, driftMat)
  for (const [i, o] of [water, reflection, haze, sparks].entries()) {
    o.frustumCulled = false
    o.renderOrder = i
  }
  s.scene.add(water, reflection, haze, sparks)

  /** How lit the smoke is: every burst flares it, fading over a second or so. */
  const flash = (t: number): number => {
    let f = 0
    for (const sh of shells) {
      let since = t - sh.launch - sh.rise
      if (sh.show) {
        const local = t - SHOW_START_S - sh.launch
        if (local < 0) continue
        since = (local % CYCLE_S) - sh.rise
      }
      if (since >= 0 && since < 3) f += Math.exp(-since * 2.2) * (sh.show ? 0.5 : 1)
    }
    return Math.min(1, f)
  }

  // The camera: the chase, the pull-back, the wide shot.
  const hero = shells[0]
  const wide = new Vector3(side * 7, 3.5, 26)
  const wideLook = new Vector3(side * 7, 14, -7)
  // Not all the way to the middle of the free side, so the bursts' far edges stay in frame.
  const open = 0.5 + (openX(box) - 0.5) * 0.8
  const rocketAt = (t: number, out: Vector3): Vector3 => {
    const k = Math.min(1, Math.max(0, t / hero.rise))
    return out.lerpVectors(hero.from, hero.apex, 1 - (1 - k) * (1 - k))
  }
  const behind = new Vector3(-side * 1.1, -1.9, 3.2)
  const pos = new Vector3()
  const look = new Vector3()
  const tmp = new Vector3()
  const chaseEnd = rocketAt(CHASE_S - 0.12, new Vector3()).add(behind)
  const placeCamera = (t: number): void => {
    if (t < CHASE_S) {
      // Lagging the shell, so its trail streams past the lens, with a little handheld drift.
      rocketAt(t - 0.12, pos).add(behind)
      pos.x += Math.sin(t * 5.3) * 0.07
      pos.y = Math.max(0.5, pos.y + Math.sin(t * 4.1) * 0.05)
      rocketAt(t, look).y += 2.2
    } else if (t < SHOW_START_S) {
      const u = smooth((t - CHASE_S) / (SHOW_START_S - CHASE_S))
      pos.lerpVectors(chaseEnd, wide, u)
      // Arc round rather than straight back: out to the side and up on the way.
      pos.x += side * Math.sin(u * Math.PI) * 5
      pos.y += Math.sin(u * Math.PI) * 2.5
      look.lerpVectors(tmp.copy(hero.apex), wideLook, u)
    } else {
      // Settled: the house drift, a slow sway about the show.
      const { angle, bob } = houseDrift(t - SHOW_START_S)
      pos.copy(wide).sub(wideLook).applyAxisAngle(UP, angle).add(wideLook)
      const frame = 2 * pos.distanceTo(wideLook) * Math.tan((s.camera.fov * Math.PI) / 360)
      pos.y += bob * frame
      look.copy(wideLook)
    }
    s.camera.position.copy(pos)
    s.camera.lookAt(look)
    // Centred while chasing the shell; the show settles into the side the text leaves free.
    aim(s.camera, 0.5 + (open - 0.5) * smooth((t - CHASE_S) / (SHOW_START_S - CHASE_S)))
  }

  let lastT = 0
  let shift = 0
  const draw = (t: number): void => {
    lastT = t
    const sec = (t + shift) / 1000
    uniforms.uTime.value = sec
    driftMat.uniforms.uFlash.value = flash(sec)
    placeCamera(sec)
    // The text is not there during the drone shot, so neither is the veil over it.
    s.veil(0.86 * smooth((sec - (SHOW_START_S - 0.5)) / 0.5))
    s.render()
  }

  return {
    introMs: INTRO_MS,
    frame: draw,
    // No intro under reduced motion: the wide shot, mid-show.
    still: () => {
      shift = 0
      draw(INTRO_MS + 2300)
    },
    resize: (w, h) => {
      s.resize(w, h)
      uniforms.uScale.value = s.pointScale()
    },
    skipIntro: () => {
      if (lastT + shift < INTRO_MS) shift = INTRO_MS - lastT
    },
    dispose: s.dispose
  }
}

export default factory
