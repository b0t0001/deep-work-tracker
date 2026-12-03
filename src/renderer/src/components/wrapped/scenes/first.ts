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
 * The shells behave as real ones do: a rising shell sheds a comet tail of
 * sparks that fall and cool; the break throws its stars out as a sphere (a
 * peony with a slower pistil inside it), drag stops them and gravity bends
 * their streaks down; each star burns out on its own clock - crackle stars
 * into a cluster of pops, strobes blinking, willows and the brocade with
 * glittering trails - and each break leaves smoke that every later burst lights.
 *
 * Every spark is placed by the vertex shader from the time alone, so a frame
 * costs the CPU the camera and a handful of uniforms. Four draws: water,
 * reflection, haze, and one for every star, tail and puff.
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
/**
 * The show's shells start while the camera is still pulling back, so a skip to
 * the wide shot lands with a rocket already climbing rather than on a burst
 * hanging alone in a still frame.
 */
const SHELLS_START_S = CHASE_S + 0.4
/** The show repeats on this cycle; every shell is out before its slot comes round. */
const CYCLE_S = 10
const SHOW_SHELLS = 18
const SPARKS = 200
const HERO_SPARKS = 380
/** A star's streak: its own path over the last TRAIL x TRAIL_DT seconds. */
const TRAIL = 14
const TRAIL_DT = 0.035
/** The comet tail: sparks shed by the rising shell, each falling and cooling on its own. */
const ROCKET_TRAIL = 140
/** Seconds a shed spark lives: the comet tail is this long. */
const ROCKET_LIFE = 1.1
const PUFFS = 8
const UP = new Vector3(0, 1, 0)

/** Shell kinds. */
const PEONY = 0
const CRACKLE = 1
const WILLOW = 2
const STROBE = 3
/** The hero: a gold brocade, long-hanging with glittering trails - the Falling Rocket. */
const BROCADE = 4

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
  /** A peony's inner sphere, slower and in another colour, which is what reads as depth. */
  pistil: Color | null
}

const SPARK_VERT = `
${HASH}
attribute vec4 shell;   // launch, rise, show (0/1), kind
attribute vec3 from;
attribute vec3 apex;
attribute vec3 dir;     // unit direction times the star's share of the shell's speed
attribute vec4 phys;    // speed, drag, gravity, life
attribute vec4 meta;    // trail index, role (0 star, 1 rocket, 2 smoke, 3 light), seed, burnout (0-1 of life)
attribute vec3 color;
uniform float uTime;
uniform float uShowStart;
uniform float uScale;
uniform float uMirror;
uniform float uFlash;
uniform vec3 uSmoke;
uniform vec3 uWarm;
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;

vec3 rocketAt(float s) {
  float k = clamp(s / shell.y, 0.0, 1.0);
  // Decelerating as it climbs: fast off the rack, slowing to the break.
  vec3 p = mix(from, apex, 1.0 - (1.0 - k) * (1.0 - k));
  p.x += sin(s * 23.0 + meta.z * 9.0) * 0.05 * (1.0 - k);
  return p;
}

// Drag and gravity, integrated: outward motion dies away and the star sinks at g/k.
vec3 starAt(float tau) {
  float k = phys.y;
  float e = (1.0 - exp(-k * tau)) / k;
  return apex + dir * phys.x * e - vec3(0.0, phys.z, 0.0) * (tau - e) / k;
}

void main() {
  float tl = uTime - shell.x;
  if (shell.z > 0.5) {
    float since = uTime - uShowStart - shell.x;
    tl = since < 0.0 ? -1.0 : mod(since, ${CYCLE_S.toFixed(1)});
  }
  float j = meta.x;
  float seed = meta.z;
  vec3 p = vec3(0.0, -100.0, 0.0);
  float alpha = 0.0;
  float size = 0.0;
  vec3 col = color;
  vSoft = 0.0;
  if (meta.y > 2.5) {
    // The shell's light in the haze: a warm glow riding the rocket up, then the
    // break's flare, which dies fast and leaves a faint afterglow.
    vSoft = 1.0;
    if (tl >= 0.0 && tl < shell.y) {
      p = rocketAt(tl);
      size = 3.2;
      alpha = 0.16;
      col = vec3(1.0, 0.8, 0.55);
    } else if (tl >= shell.y) {
      float tau = tl - shell.y;
      p = apex - vec3(0.0, phys.z * 0.05 * tau * tau, 0.0);
      float radius = phys.x / phys.y;
      size = radius * (2.6 + 0.6 * (1.0 - exp(-tau * 3.0)));
      alpha = (0.55 * exp(-tau * 2.6) + 0.05 * exp(-tau * 0.5)) * smoothstep(0.0, 0.04, tau);
      col = mix(vec3(1.0, 0.95, 0.85), color, 0.6);
    }
  } else if (meta.y > 1.5) {
    // Smoke: a puff left where the shell broke, lit by its burst and by every one after.
    float tau = tl - shell.y;
    if (tau > 0.0) {
      float spread = 1.0 - exp(-tau * 1.2);
      p = apex + dir * phys.x / phys.y * 0.55 * spread + vec3(0.35, 0.06, 0.0) * tau;
      p.y -= 0.12 * tau * tau * 0.1;
      size = 2.2 + 4.5 * spread + 0.25 * tau;
      float lit = exp(-tau * 2.5);
      col = mix(uSmoke, color, 0.55 * lit) + uWarm * 0.35 * uFlash;
      alpha = (0.05 + 0.12 * lit) * smoothstep(0.0, 0.3, tau) * (1.0 - smoothstep(4.0, 8.5, tau));
      vSoft = 1.0;
    }
  } else if (meta.y > 0.5) {
    // The comet tail: every vertex a spark shed at its own moment, falling and cooling.
    float life = ${ROCKET_LIFE.toFixed(2)};
    float age = life * j / ${ROCKET_TRAIL.toFixed(1)};
    float s = tl - age;
    bool head = j < 0.5;
    if (s >= 0.0 && s <= shell.y && (!head || tl <= shell.y)) {
      vec3 jit = vec3(hash11(seed * 13.0 + j), hash11(seed * 7.0 + j * 1.7), hash11(seed * 3.0 + j * 2.3)) - 0.5;
      p = rocketAt(s) + jit * age * 2.2 - vec3(0.0, 1.2 * age + 2.6 * age * age, 0.0);
      // White-yellow at the shell, orange as it cools, a dull red as it dies.
      col = mix(vec3(1.0, 0.93, 0.72), vec3(1.0, 0.52, 0.16), smoothstep(0.0, 0.25, age));
      col = mix(col, vec3(0.62, 0.16, 0.05), smoothstep(0.3, 0.7, age));
      float flick = 0.6 + 0.8 * step(0.35, hash11(seed * 5.0 + j * 3.1 + floor(uTime * 26.0)));
      alpha = head ? 1.4 : pow(1.0 - age / life, 1.3) * flick * 0.8;
      // Once the shell has broken, what it left behind is dim beside the burst.
      alpha *= tl > shell.y ? exp(-(tl - shell.y) * 7.0) : 1.0;
      size = head ? 0.42 : 0.07 + 0.06 * (1.0 - age / life);
      if (head) col = vec3(1.0, 0.97, 0.9);
    }
  } else {
    float tau0 = tl - shell.y;
    float life = phys.w;
    // Each star burns out on its own clock, so the burst thins rather than switching off.
    float burn = life * meta.w;
    float kind = shell.w;
    if (kind > 0.5 && kind < 1.5 && tau0 > burn) {
      // Crackle: the star bursts into a cluster of tiny white pops, one per trail vertex.
      float at = tau0 - burn - j * 0.016;
      if (at > 0.0 && at < 0.07 && tau0 < burn + 0.4) {
        vec3 jit = vec3(hash11(seed * 17.0 + j), hash11(seed * 11.0 + j * 2.1), hash11(seed * 5.0 + j * 3.3)) - 0.5;
        p = starAt(burn) + jit * (0.5 + j * 0.06);
        col = vec3(1.0, 0.96, 0.85);
        alpha = 1.6 * (1.0 - at / 0.07);
        size = 0.2;
      }
    } else {
      float tau = tau0 - j * ${TRAIL_DT.toFixed(3)};
      if (tau0 >= 0.0 && tau >= 0.0 && tau < burn) {
        p = starAt(tau);
        bool head = j < 0.5;
        // The star at the moment it was here: white-hot at the break, then its colour,
        // dimming through its last fifth.
        float bright = 1.0 - smoothstep(burn * 0.8, burn, tau);
        bright *= (1.0 + 0.7 * exp(-tau * 12.0)) * smoothstep(0.0, 0.05, tau);
        // The streak behind it is fainter and thinner the older it is.
        float tail = pow(1.0 - j / ${TRAIL.toFixed(1)}, 1.7);
        alpha = bright * (head ? 1.0 : 0.55 * tail);
        col = mix(vec3(1.0, 0.97, 0.9), color, smoothstep(0.0, 0.07, tau));
        if (!head) col = mix(col, col * vec3(1.0, 0.75, 0.55), j / ${TRAIL.toFixed(1)});
        if (kind > 3.5 || (kind > 1.5 && kind < 2.5)) {
          // Brocade and willow: the trail glitters, each spark winking on its own.
          float g = step(0.62, hash11(seed * 13.0 + j * 7.1 + floor(uTime * 24.0)));
          alpha *= head ? 1.0 : 0.3 + 1.9 * g;
        }
        if (kind > 2.5 && kind < 3.5 && tau > life * 0.3) {
          // Strobe: the stars blink white, each out of step with the others.
          col = vec3(1.0);
          alpha *= step(0.55, fract(uTime * 8.0 + seed * 7.0)) * 1.4;
        }
        size = (head ? 0.3 : 0.2 * (1.0 - 0.55 * j / ${TRAIL.toFixed(1)})) * (1.0 + 0.5 * exp(-tau * 10.0));
      }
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
  vAlpha *= px < 2.0 && vSoft < 0.5 ? 1.6 : 1.0;
  gl_PointSize = alpha < 0.003 ? 0.0 : clamp(px, 2.0, vSoft > 0.5 ? 320.0 : 26.0);
  gl_Position = projectionMatrix * mv;
}
`

const SOFT_FRAG = `
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(q, q);
  if (r2 > 1.0 || vAlpha < 0.003) discard;
  // A hot core and a soft glow, so overlapping sparks add up to a bloom; smoke is all glow.
  float a = (vSoft > 0.5 ? (1.0 - r2) * (1.0 - r2) : exp(-r2 * 6.0) + 0.6 * exp(-r2 * 26.0)) * vAlpha;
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
      kind: BROCADE,
      from: new Vector3(side * 7, 0, -4),
      apex: new Vector3(side * 8, 14, -6.5),
      speed: 11,
      drag: 1.4,
      gravity: 3.4,
      // Long, so its gold is still falling through the show: the Falling Rocket.
      life: 5.2,
      colours: [gold, glow, gold],
      pistil: null
    }
  ]
  for (let k = 0; k < SHOW_SHELLS; k++) {
    const roll = random()
    const kind = roll < 0.4 ? PEONY : roll < 0.6 ? WILLOW : roll < 0.82 ? CRACKLE : STROBE
    // Round the wide shot's subject, leaning away from the text; high ones may cross above it.
    const apex = new Vector3(
      side * (7 + (random() - 0.55) * 13),
      11 + random() * 12,
      -15 + random() * 13
    )
    const peony = kind === PEONY
    shells.push({
      launch: k * (CYCLE_S / SHOW_SHELLS) * 0.75 + random() * 0.35,
      rise: 0.9 + random() * 0.5,
      show: true,
      kind,
      from: new Vector3(apex.x + (random() - 0.5) * 2, 0, apex.z + (random() - 0.5) * 2),
      apex,
      // Speed over drag is the burst's radius; gravity over drag how fast it sinks.
      speed: kind === WILLOW ? 8 : 12 + random() * 2.5,
      drag: kind === WILLOW ? 1.3 : 1.8,
      gravity: kind === WILLOW ? 3.2 : 5.5,
      life: kind === WILLOW ? 4.5 : kind === CRACKLE ? 2.2 : 2.6 + random() * 0.6,
      // Near-monochrome, as the house look asks: most of the show is silver and
      // warm white, a peony in one of three takes a colour, and gold is the hero's alone.
      colours:
        kind === WILLOW || kind === CRACKLE
          ? [silver]
          : kind === STROBE || (peony && random() < 0.67)
            ? [warm]
            : [pick()],
      pistil: peony ? (random() < 0.5 ? silver : pick()) : null
    })
  }

  // The stars, the rockets and the smoke, every trail point a vertex.
  const stars = HERO_SPARKS + SPARKS * (shells.length - 1)
  const n = stars * TRAIL + shells.length * (ROCKET_TRAIL + PUFFS + 1)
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
  const write = (
    sh: Shell,
    d: Vector3,
    c: Color,
    j: number,
    role: number,
    seed: number,
    burn: number
  ): void => {
    buf.shell.set([sh.launch, sh.rise, sh.show ? 1 : 0, sh.kind], v * 4)
    buf.from.set([sh.from.x, sh.from.y, sh.from.z], v * 3)
    buf.apex.set([sh.apex.x, sh.apex.y, sh.apex.z], v * 3)
    buf.dir.set([d.x, d.y, d.z], v * 3)
    buf.phys.set([sh.speed, sh.drag, sh.gravity, sh.life], v * 4)
    buf.meta.set([j, role, seed, burn], v * 4)
    buf.color.set([c.r, c.g, c.b], v * 3)
    v++
  }
  const d = new Vector3()
  shells.forEach((sh, i) => {
    const count = i === 0 ? HERO_SPARKS : SPARKS
    const inner = sh.pistil === null ? 0 : Math.round(count * 0.3)
    const outer = count - inner
    for (let k = 0; k < count; k++) {
      // Two Fibonacci spheres, the shell and its pistil, each jittered only a little:
      // the stars of one break leave together, which is what makes it a sphere.
      const pistil = k >= outer
      const m = pistil ? inner : outer
      const q = pistil ? k - outer : k
      const y = 1 - (2 * (q + 0.5)) / m
      const r = Math.sqrt(1 - y * y)
      const a = q * 2.39996 + (pistil ? 1.3 : 0)
      d.set(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(
        (pistil ? 0.45 : 1) * (0.95 + random() * 0.08)
      )
      const c = pistil && sh.pistil !== null ? sh.pistil : sh.colours[k % sh.colours.length]
      const seed = random()
      const burn = sh.kind === CRACKLE ? 0.5 + random() * 0.25 : 0.72 + random() * 0.28
      for (let j = 0; j < TRAIL; j++) write(sh, d, c, j, 0, seed, burn)
    }
    for (let j = 0; j < ROCKET_TRAIL; j++) write(sh, d.set(0, 0, 0), warm, j, 1, random(), 1)
    // The smoke takes the burst's colour while it is lit by it.
    const tint = sh.colours[0]
    for (let k = 0; k < PUFFS; k++) {
      d.set(random() - 0.5, random() - 0.5, random() - 0.5).normalize()
      write(sh, d, tint, 0, 2, random(), 1)
    }
    write(sh, d.set(0, 0, 0), tint, 0, 3, random(), 1)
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
    uShowStart: { value: SHELLS_START_S },
    uScale: { value: s.pointScale() },
    uFlash: { value: 0 },
    uSmoke: { value: new Color('#3d4446') },
    uWarm: { value: warm }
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
  // A thin ambient haze; the burst smoke proper is in the sparks' buffer.
  const SMOKE = 14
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
        uFlash: uniforms.uFlash,
        uSmoke: uniforms.uSmoke,
        uWarm: uniforms.uWarm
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
        const local = t - SHELLS_START_S - sh.launch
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
  // Off to the side and below, so the comet tail streams down across the frame;
  // easing back as the shell nears its break, so the burst is seen from outside it.
  const near = new Vector3(-side * 2.6, 0.2, 4.2)
  const far = new Vector3(-side * 4.6, -3.6, 10.5)
  const behind = (t: number, out: Vector3): Vector3 =>
    out.lerpVectors(near, far, smooth((t - 0.4) / (CHASE_S - 0.4)))
  const pos = new Vector3()
  const look = new Vector3()
  const tmp = new Vector3()
  const chaseEnd = rocketAt(CHASE_S - 0.12, new Vector3()).add(behind(CHASE_S, tmp))
  const placeCamera = (t: number): void => {
    if (t < CHASE_S) {
      // Lagging the shell, so its trail streams past the lens, with a little handheld drift.
      rocketAt(t - 0.12, pos).add(behind(t, tmp))
      pos.x += Math.sin(t * 5.3) * 0.07
      pos.y = Math.max(0.5, pos.y + Math.sin(t * 4.1) * 0.05)
      rocketAt(t, look).y += 0.2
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
    uniforms.uFlash.value = flash(sec)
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
