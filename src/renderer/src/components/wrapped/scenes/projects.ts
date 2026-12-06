/**
 * `projects`: five trails of light racing along one ribbon through space, the
 * leader's speed set by the hours the project took.
 *
 * *"maybe show like a few trails of light racing or something, and HW taking
 * the lead, where the speed is proportional to the time spent. the light in
 * this case should like warp around and stuff, it's an arbitrary path."*
 *
 * Reference: long-exposure light-trail photography, not glowing tubes. In a
 * real frame (highway trails; steel-wool spin) a trail is a **bundle of sharp
 * hairlines** with dark between them - headlights, running lights, sparks -
 * blazing white at the source and thinning and cooling behind it. So every
 * strand here is a dense run of 1-2 pixel dots, never a soft sausage, and the
 * only wide light is the head's own halo and spikes.
 *
 * The race: trail `i` advances at `pace` x the leader's speed, so after three
 * seconds the field is strung out in the true order of hours. Then the speeds
 * ease to one cruise (the integral of the blend is exact, so there is no kink)
 * and the standing is frozen: the pack keeps flowing along the warping ribbon
 * without the composition drifting apart for as long as the slide is held.
 * From `SURGE_T0` one trail at a time bursts ahead and eases back to its place
 * (`surgeShape`, smooth in position, speed and acceleration), never far enough
 * to pass the trail in front, so the standing on screen is always the true one.
 *
 * The ribbon and the label layout read the same `pathAt` - one table of sine
 * terms in `@shared/wrappedScenes/race`, which also generates the GLSL.
 *
 * Text margin: a strand's own light is capped over the measured text lines.
 * No plate, no scrim.
 *
 * Draw calls: 5 (strands, heads, dust, label connectors, labels).
 */
import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  LinearFilter,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  NoColorSpace,
  OrthographicCamera,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4
} from 'three'
import {
  LANE_GAP,
  PATH_GLSL,
  laneAt,
  pathAt,
  racers,
  surgeHeights,
  surgeShape,
  surgeSlot
} from '@shared/wrappedScenes/race'
import { capFor, lineRects, rgb } from '../contrast'
import type { SceneContext, WrappedScene } from '../scene'
import { warmUp } from '../sceneKitA'

const MAX_TRAILS = 5
/** Seconds of trail behind each head: the exposure. */
const EXPOSURE = 4.0
/** How fast light falls off behind the head, in seconds. */
const TAU = 1.45
/** Ribbon units a second at pace 1. */
const V_LEAD = 2.4
/** The race: speeds blend to one cruise between these, so the standing freezes. */
const RACE_T0 = 2.4
const RACE_T1 = 3.0
const INTRO_MS = 3000
/** The hold the still frame shows. */
const STILL_AT = (INTRO_MS + 2600) / 1000
const FOV = 42
/** How far a trail's own filaments twist per unit of the ribbon's length. */
const TWIST = 0.22
/*
 * The gap between two lanes is `LANE_GAP` in the shared race file, which also
 * squeezes the stack toward the axis through a tight turn.
 *
 * The lanes are a flat stack, highest-ranked at the top, and they do **not**
 * turn with `TWIST`. They did at first, spread around the ribbon's axis, and
 * that put two trails a dead heat apart in hours more than a lane's diameter
 * apart on screen - so the standing read as an order the hours do not give.
 * A stack only ever separates the lanes across the direction of travel.
 */

type Rgb = [number, number, number]
/** sRGB 0..1: these shaders write straight to a target the host copies out. */
const srgb = (hex: string): Rgb => rgb(hex).map((v) => v / 255) as Rgb
const mix3 = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => v + (b[i] - v) * t) as Rgb
const WHITE: Rgb = [1, 1, 1]

let seed = 20262012
const rnd = (): number => {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/**
 * How far along the ribbon a trail of this pace is after `u` seconds.
 * `J` is the exact integral of the smoothstep that blends each pace into the
 * common cruise, so position stays smooth where speed changes.
 */
function jInt(u: number): number {
  if (u <= RACE_T0) return 0
  if (u >= RACE_T1) return u - 0.5 * (RACE_T0 + RACE_T1)
  const x = (u - RACE_T0) / (RACE_T1 - RACE_T0)
  return (RACE_T1 - RACE_T0) * (x * x * x - 0.5 * x * x * x * x)
}

const J_GLSL = /* glsl */ `
float jInt(float u){
  if (u <= ${RACE_T0.toFixed(3)}) return 0.0;
  if (u >= ${RACE_T1.toFixed(3)}) return u - ${(0.5 * (RACE_T0 + RACE_T1)).toFixed(4)};
  float x = (u - ${RACE_T0.toFixed(3)}) / ${(RACE_T1 - RACE_T0).toFixed(4)};
  return ${(RACE_T1 - RACE_T0).toFixed(4)} * (x*x*x - 0.5*x*x*x*x);
}
`

/**
 * Cap a strand's own light behind type: the slide's measured text lines, and
 * the scene's own project labels. Nothing is darkened and nothing is drawn
 * behind the words - the light is only held down, in a soft margin that hugs
 * them.
 *
 * The distance is measured from the sprite's *edge*, not its centre, which is
 * the only reason it works at all: this runs per vertex, and a point sprite is
 * drawn around its vertex. A head whose centre sits twenty pixels clear of the
 * caption is barely capped, and then paints fifteen pixels of its glow inside
 * it - which is exactly the white smudge that sat on the word "anything" and
 * read 1.23:1 against a caption that is otherwise white on black. Capping by
 * the centre asks the wrong question of a sprite that has width. The labels need it because a trail curls back in front of its own
 * head often enough, and the leader's label is the one that matters most.
 */
/**
 * How many capped strands may pile up on one pixel before the cap is a lie.
 *
 * `keepOffText` runs per vertex and the strands blend additively, so capping
 * each one bounds a strand and not a *bunch* of them: five strands each sitting
 * exactly on the cap paint five times the cap. Measured on the held frame,
 * where a bunch crosses the caption: the background under a glyph read 0.80
 * linear against the 0.183 that 4.5:1 allows, 4.4x over, and the caption
 * measured 1.23:1 against white. Lowering the per-strand cap by this much is
 * what a per-vertex pass can do about a sum; bounding the sum itself would mean
 * rendering the scene to its own target and capping the composite, which is a
 * full-screen pass for one caption.
 *
 * It only dims light that is already directly under the words, which is where
 * the scene wants it dim anyway.
 */
const CAP_PILE = 5

const KEEP_GLSL = /* glsl */ `
uniform vec2 uRes; uniform vec4 uLine[3]; uniform vec4 uTag[${MAX_TRAILS}];
uniform float uCap; uniform float uMargin; uniform float uTagMargin;
vec3 keepOffText(vec3 c, vec4 clip, float radius){
  vec2 sp = (clip.xy / clip.w * 0.5 + 0.5) * uRes;
  float over = 0.0;
  for (int i = 0; i < 3; i++) {
    vec2 d = max(uLine[i].xy - sp, sp - uLine[i].zw);
    over = max(over, 1.0 - smoothstep(0.0, uMargin, max(d.x, d.y) - radius));
  }
  for (int i = 0; i < ${MAX_TRAILS}; i++) {
    vec2 d = max(uTag[i].xy - sp, sp - uTag[i].zw);
    over = max(over, 1.0 - smoothstep(0.0, uTagMargin, max(d.x, d.y) - radius));
  }
  return mix(c, min(c, vec3(uCap)), over);
}
`

const STRAND_VERT = /* glsl */ `
attribute float aSpeed, aBright, aSize, aHot, aFly, aHead, aSlot, aSurge;
attribute vec2 aLane;
attribute vec3 aHue;
uniform float uT, uCruise, uRoll, uPr, uBoost, uM;
varying vec3 vC;
varying float vHead;
${PATH_GLSL}
${J_GLSL}
${KEEP_GLSL}
void main(){
  float age = position.x;
  float u = uT - age;
  vHead = aHead;
  if (u < 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vC = vec3(0.0); return; }
  float v = aSpeed;
  float s = v * u + (uCruise - v) * jInt(u) + aSurge * surge(u, aSlot, uM);
  vec3 P = pathAt(s);
  vec3 T = normalize(pathVel(s));
  vec3 N = normalize(cross(T, vec3(0.0, 1.0, 0.0)));
  vec3 B = cross(N, T);
  float a = TWIST_K * s + uRoll;
  float c = cos(a), sn = sin(a);
  vec2 o =
    aLane * laneSqueeze(s) + vec2(position.y * c - position.z * sn, position.y * sn + position.z * c) * (1.0 + aFly * age);
  vec4 mv = modelViewMatrix * vec4(P + N * o.x + B * o.y, 1.0);
  float depth = max(-mv.z, 0.4);
  gl_Position = projectionMatrix * mv;
  float hot = clamp(aHot * exp(-age * 5.5) + uBoost * exp(-age * 9.0), 0.0, 1.0);
  float fade = exp(-age / ${TAU.toFixed(3)}) * aBright * clamp(7.0 / depth, 0.45, 1.5);
  gl_PointSize = max(1.0, aSize * uPr * clamp(6.5 / depth, 0.7, 1.6));
  vC = keepOffText(mix(aHue, vec3(1.0), hot) * fade, gl_Position, gl_PointSize * 0.5);
}
`.replace('TWIST_K', TWIST.toFixed(3))

/**
 * A strand dot is a tight pinpoint, so a run of them reads as a hairline; a
 * head is the source itself - a blazing core, a tight halo and the four spikes
 * a bright point gets through a lens.
 *
 * Both are in one shader because they share the vertex shader, and that is the
 * expensive one to compile: as two materials it was built twice and the slide's
 * first frame cost 247 ms. One program, one geometry, one draw call.
 */
const STRAND_FRAG = /* glsl */ `
varying vec3 vC;
varying float vHead;
void main(){
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(p, p);
  if (d2 > 1.0) discard;
  if (vHead < 0.5) {
    gl_FragColor = vec4(vC * exp(-d2 * 5.0), 1.0);
    return;
  }
  float d = sqrt(d2);
  float core = 1.0 - smoothstep(0.0, 0.14, d);
  float halo = exp(-d2 * 11.0) * 0.45;
  vec2 q = vec2(p.x + p.y, p.x - p.y) * 0.70711;
  float spike =
    exp(-abs(p.x) * 24.0) * exp(-p.y * p.y * 26.0) +
    exp(-abs(p.y) * 24.0) * exp(-p.x * p.x * 26.0) +
    0.5 * (exp(-abs(q.x) * 30.0) * exp(-q.y * q.y * 34.0) +
           exp(-abs(q.y) * 30.0) * exp(-q.x * q.x * 34.0));
  gl_FragColor = vec4(vC * (core * 2.2 + halo + spike * 0.6) * (1.0 - smoothstep(0.82, 1.0, d)), 1.0);
}
`

const DUST_VERT = /* glsl */ `
attribute float aSize;
attribute vec3 aHue;
uniform float uCamX, uPr, uSpan;
varying vec3 vC;
${KEEP_GLSL}
void main(){
  // The pack runs forever, so the dust wraps around the camera rather than running out.
  vec3 w = position;
  w.x = mod(w.x - uCamX + uSpan * 0.5, uSpan) + uCamX - uSpan * 0.5;
  vec4 mv = modelViewMatrix * vec4(w, 1.0);
  float depth = max(-mv.z, 0.4);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(1.0, aSize * uPr);
  vC = keepOffText(aHue * clamp(9.0 / depth, 0.2, 1.0), gl_Position, gl_PointSize * 0.5);
}
`
const DUST_FRAG = /* glsl */ `
varying vec3 vC;
void main(){
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(p, p);
  if (d2 > 1.0) discard;
  gl_FragColor = vec4(vC * exp(-d2 * 6.0), 1.0);
}
`

const LABEL_VERT = /* glsl */ `
attribute vec2 aUv;
attribute vec3 aHue;
attribute float aAlpha;
varying vec2 vUv; varying vec3 vC;
void main(){ vUv = aUv; vC = aHue * aAlpha; gl_Position = vec4(position.xy, 0.0, 1.0); }
`
const LABEL_FRAG = /* glsl */ `
uniform sampler2D uAtlas;
varying vec2 vUv; varying vec3 vC;
void main(){ gl_FragColor = vec4(vC * texture2D(uAtlas, vUv).a, 1.0); }
`

interface Box {
  l: number
  t: number
  r: number
  b: number
}
const hits = (a: Box, b: Box, pad = 0): boolean =>
  a.l < b.r + pad && a.r > b.l - pad && a.t < b.b + pad && a.b > b.t - pad

/** See the probe in `layoutLabels`. Only a check ever defines this. */
type ProbeWindow = Window & { __raceProbe?: number[][] }

/**
 * Clear `box` of `rect` by the shallowest way out that stays in frame, so the
 * move is the penetration depth and falls to zero as the two part. Moving it
 * to one named edge instead - `l = rect.r + pad`, which is what this replaced
 * - is a jump of the rect's whole width the frame a box touches the rect's
 * *far* side.
 *
 * This is only continuous because a label's drawn position is carried between
 * frames and rate limited (see `FOLLOW`): a box that was clear last frame can
 * only have entered this one by a step, so the shallowest way out is the way
 * it came in and the push is about a step deep. With none of the ways out left
 * the box is moved the way `fall` names, which is the old behavior.
 */
type Way = 'r' | 'l' | 'd' | 'u'
/** Clearing the slide's own text: any way out that stays in frame. */
const WAYS: readonly Way[] = ['r', 'l', 'd', 'u']
/**
 * Clearing another label, down first so a tie still reads as the standing.
 *
 * Sideways has to be on the list. The lanes are a flat stack and every label
 * sits at the same offset from its own head, so two labels converge **side by
 * side**: by the frame they touch, they already overlap vertically from top to
 * bottom, and both ways up or down are a full `cell.h + 8` - the 46 px step
 * measured here, and 89 px where it crossed two. Across is the way they met,
 * so across is the way that parts them by the depth they have grown into each
 * other. A label shifted off its own head is what the tie hairline below is
 * for.
 */
const STACK: readonly Way[] = ['d', 'u', 'r', 'l']
/**
 * How far the eased direction of travel may turn in one frame, as a chord of
 * the unit circle. It reaches the anchor below multiplied by `gap + cell.w /
 * 2` - about 120 px at 1150 - so this is what keeps a turn inside a few
 * pixels a frame however fast the direction underneath it swings.
 */
const MAX_TURN = 0.06
/**
 * On top of whatever its own head moved, how far a label may travel in one
 * frame, in CSS px. The head's own step is the allowance because that is the
 * motion the eye reads the label as having; the floor is for the anchor's own
 * swing through a turn, which happens at the moment the head is barely moving.
 */
const FOLLOW = 9
const clearOf = (
  box: Box,
  rect: Box,
  pad: number,
  ways: readonly Way[],
  room: (w: Way) => boolean,
  was: Way | null,
  fall: Way
): { l: number; t: number; way: Way } => {
  const to = (w: Way): number => {
    if (w === 'r') return rect.r + pad - box.l
    if (w === 'l') return rect.l - pad - box.r
    if (w === 'd') return rect.b + pad - box.t
    return rect.t - pad - box.b
  }
  // The way out is chosen while the overlap is shallow and held until the two
  // part. Taking the shallowest afresh every frame flips side the moment
  // another way becomes shallower, which is its own jump: measured at
  // 1900x1000, a label pinned to its neighbor's left side for several seconds
  // crossed to above it in one frame, 55 px with its head moving 1.5 px.
  let way = was !== null && ways.includes(was) && room(was) ? was : null
  if (way === null) {
    for (const w of ways) {
      if (!room(w)) continue
      if (way === null || Math.abs(to(w)) < Math.abs(to(way))) way = w
    }
  }
  if (way === null) way = fall
  const d = to(way)
  const flat = way === 'r' || way === 'l'
  return { l: box.l + (flat ? d : 0), t: box.t + (flat ? 0 : d), way }
}

export default function projects(ctx: SceneContext): WrappedScene {
  const { renderer, palette } = ctx
  let width = Math.max(1, ctx.width)
  let height = Math.max(1, ctx.height)
  const { cyan, pink, cobalt, light } = palette.hues

  const field = racers(ctx.slide.rows, MAX_TRAILS)
  const n = field.length
  // The leader cools into cyan, the field behind it into pink and cobalt, each
  // dimmer than the one ahead. Cobalt is lifted toward the light: unmixed it
  // sits too close to the ground to read as a trail at the back of the field.
  const HUES: Rgb[] = [
    mix3(srgb(cyan), WHITE, 0.2),
    mix3(srgb(pink), WHITE, 0.12),
    mix3(srgb(cobalt), WHITE, 0.3),
    mix3(srgb(pink), WHITE, 0.05),
    mix3(srgb(cobalt), WHITE, 0.22)
  ]
  const BRIGHT = [1.9, 1.5, 1.24, 1.06, 0.98]
  const HOT = [0.92, 0.6, 0.46, 0.38, 0.34]
  const speeds = field.map((r) => V_LEAD * r.pace)
  const cruise = n > 0 ? speeds.reduce((a, v) => a + v, 0) / n : V_LEAD
  // Bursts of speed once the standing has settled: one trail at a time, never
  // past the trail ahead. `RACE_T0..T1` mean is how far apart the cruise
  // positions sit per unit of speed - the integral of `jInt`.
  const surges = surgeHeights(speeds, cruise, 0.5 * (RACE_T0 + RACE_T1))
  const slots = field.map((_, i) => surgeSlot(i, n))

  // ---- the strands: one run of dots per filament, per trail
  seed = 20262012
  const P: number[] = []
  const A: Record<'speed' | 'bright' | 'size' | 'hot' | 'fly' | 'slot' | 'surge', number[]> = {
    slot: [],
    surge: [],
    speed: [],
    bright: [],
    size: [],
    hot: [],
    fly: []
  }
  const HU: number[] = []
  const LANE: number[] = []
  const HEAD: number[] = []
  /** Lane `i`: across the ribbon, ranked from the top. */
  const laneY = (i: number): number => ((n - 1) / 2 - i) * LANE_GAP
  const push = (
    age: number,
    ox: number,
    oy: number,
    i: number,
    bright: number,
    size: number,
    fly: number,
    head = 0
  ): void => {
    P.push(age, ox, oy)
    LANE.push(0, laneY(i))
    A.speed.push(speeds[i])
    A.slot.push(slots[i])
    A.surge.push(surges[i])
    A.bright.push(bright * BRIGHT[i])
    A.size.push(size)
    A.hot.push(head > 0 ? 1 : HOT[i])
    A.fly.push(fly)
    HEAD.push(head)
    const c = head > 0 ? mix3(HUES[i], WHITE, 0.45) : HUES[i]
    HU.push(c[0], c[1], c[2])
  }

  // The heads share the strands' buffer and program: the vertex shader is the
  // costly one to compile, and as a second material it was built twice.
  for (let i = 0; i < n; i++)
    push(0, 0, 0, i, (i === 0 ? 1.0 : 0.85) / BRIGHT[i], i === 0 ? 36 : 26, 0, 1)
  for (let i = 0; i < n; i++) {
    // Each trail keeps its own lane around the ribbon's axis; the lanes twist
    // together with `TWIST`, so the five braid rather than run in parallel.
    const samples = Math.max(460, Math.round(900 * EXPOSURE * field[i].pace))
    // A real trail is several hairlines: a hot core, a braid around it, and
    // two strays wandering wider.
    const filaments: { r: number; a: number; bright: number; size: number }[] = [
      { r: 0, a: 0, bright: 1.1, size: 2.9 }
    ]
    for (let f = 0; f < 6; f++)
      filaments.push({
        r: 0.022 + 0.04 * rnd(),
        a: (f * Math.PI) / 3 + rnd() * 0.5,
        bright: 0.6 + 0.35 * rnd(),
        size: 2.1
      })
    for (let f = 0; f < 4; f++)
      filaments.push({
        r: 0.08 + 0.075 * rnd(),
        a: rnd() * 6.2832,
        bright: 0.3 + 0.2 * rnd(),
        size: 1.7
      })
    for (const fl of filaments) {
      for (let k = 0; k < samples; k++) {
        const age = (k / (samples - 1)) * EXPOSURE
        // The braid rolls slowly around the lane as well, so the hairlines cross.
        const a = fl.a + age * 0.45
        push(age, fl.r * Math.cos(a), fl.r * Math.sin(a), i, fl.bright, fl.size, 0)
      }
    }
    // Sparks: a short spray thrown off the head, as steel wool throws them.
    for (let f = 0; f < 6; f++) {
      const a = rnd() * 6.2832
      const r = 0.05 + 0.03 * rnd()
      const fly = 3.5 + 5 * rnd()
      for (let k = 0; k < 120; k++) {
        const age = (k / 119) * 0.38
        push(age, r * Math.cos(a), r * Math.sin(a), i, 0.5, 1.6, fly)
      }
    }
  }

  const disposables: { dispose(): void }[] = []
  const U = {
    uT: { value: 0 },
    uCruise: { value: cruise },
    uM: { value: Math.max(1, n) },
    uRoll: { value: 0 },
    uPr: { value: renderer.getPixelRatio() },
    uBoost: { value: 0 },
    uRes: { value: new Vector2(1, 1) },
    uLine: { value: [new Vector4(), new Vector4(), new Vector4()] },
    uTag: { value: Array.from({ length: MAX_TRAILS }, () => new Vector4(-1e4, -1e4, -1e4, -1e4)) },
    uTagMargin: { value: 12 },
    uCap: { value: Math.min(capFor(palette.text, 1), capFor(palette.headline, 1)) / CAP_PILE },
    uMargin: { value: 26 },
    uCamX: { value: 0 },
    uSpan: { value: 44 }
  }

  const strandGeom = new BufferGeometry()
  strandGeom.setAttribute('position', new Float32BufferAttribute(P, 3))
  strandGeom.setAttribute('aHue', new Float32BufferAttribute(HU, 3))
  strandGeom.setAttribute('aLane', new Float32BufferAttribute(LANE, 2))
  strandGeom.setAttribute('aHead', new Float32BufferAttribute(HEAD, 1))
  for (const k of ['speed', 'bright', 'size', 'hot', 'fly', 'slot', 'surge'] as const)
    strandGeom.setAttribute(
      `a${k[0].toUpperCase()}${k.slice(1)}`,
      new Float32BufferAttribute(A[k], 1)
    )
  const strandMat = new ShaderMaterial({
    uniforms: U,
    vertexShader: STRAND_VERT,
    fragmentShader: STRAND_FRAG,
    blending: AdditiveBlending,
    transparent: true,
    depthTest: false,
    depthWrite: false
  })
  const strands = new Points(strandGeom, strandMat)
  strands.frustumCulled = false
  disposables.push(strandGeom, strandMat)

  // ---- dust: a far, faint field so the night has depth to move through
  const dustGeom = new BufferGeometry()
  {
    const p: number[] = []
    const hu: number[] = []
    const sz: number[] = []
    const tints: Rgb[] = [srgb(light), mix3(srgb(cyan), WHITE, 0.6), mix3(srgb(pink), WHITE, 0.7)]
    for (let k = 0; k < 1500; k++) {
      const a = rnd() * 6.2832
      const r = 1.6 + 9 * Math.pow(rnd(), 0.7)
      p.push(rnd() * U.uSpan.value, Math.sin(a) * r, Math.cos(a) * r)
      const m = Math.pow(rnd(), 3)
      hu.push(...tints[Math.floor(rnd() * 3)].map((v) => v * (0.12 + 0.55 * m)))
      sz.push(1 + 2.6 * m)
    }
    dustGeom.setAttribute('position', new Float32BufferAttribute(p, 3))
    dustGeom.setAttribute('aHue', new Float32BufferAttribute(hu, 3))
    dustGeom.setAttribute('aSize', new Float32BufferAttribute(sz, 1))
  }
  const dustMat = new ShaderMaterial({
    uniforms: U,
    vertexShader: DUST_VERT,
    fragmentShader: DUST_FRAG,
    blending: AdditiveBlending,
    transparent: true,
    depthTest: false,
    depthWrite: false
  })
  const dust = new Points(dustGeom, dustMat)
  dust.frustumCulled = false
  disposables.push(dustGeom, dustMat)

  const world = new Scene()
  world.add(dust, strands)
  const camera = new PerspectiveCamera(FOV, width / height, 0.1, 90)

  // ---- labels: the project's name and hours, at its head
  const canvas = document.createElement('canvas')
  const g2d = canvas.getContext('2d')
  const atlas = new CanvasTexture(canvas)
  atlas.colorSpace = NoColorSpace
  atlas.generateMipmaps = false
  atlas.minFilter = LinearFilter
  atlas.magFilter = LinearFilter
  disposables.push(atlas)
  /** Each label's drawn size in CSS px, and where it sits in the atlas. */
  let cells: { w: number; h: number; u0: number; u1: number; v0: number; v1: number }[] = []
  let rowH = 1

  const paintAtlas = (): void => {
    const pr = renderer.getPixelRatio()
    const name = Math.max(13, 0.0235 * height)
    const val = Math.max(11, 0.0178 * height)
    const pad = 3
    rowH = name * 1.12 + val * 1.32 + pad
    const nameFont = (px: number): string => `600 ${px.toFixed(1)}px Archivo, system-ui, sans-serif`
    const valFont = (px: number): string => `500 ${px.toFixed(1)}px Archivo, system-ui, sans-serif`
    const c = g2d
    if (c === null) {
      cells = field.map(() => ({ w: 0, h: 0, u0: 0, u1: 0, v0: 0, v1: 0 }))
      return
    }
    const maxW = 0.26 * width
    const texts = field.map((r) => {
      c.font = nameFont(name)
      let label = r.label
      if (c.measureText(label).width > maxW) {
        while (label.length > 1 && c.measureText(`${label}…`).width > maxW)
          label = label.slice(0, -1)
        label = `${label.trimEnd()}…`
      }
      c.font = valFont(val)
      return { label, value: r.value, w: Math.max(c.measureText(r.value).width, 0) }
    })
    const widths = texts.map((t) => {
      c.font = nameFont(name)
      return Math.ceil(Math.max(c.measureText(t.label).width, t.w)) + 2
    })
    const cw = Math.max(1, Math.round(Math.max(1, ...widths) * pr))
    const ch = Math.max(1, Math.round(rowH * Math.max(1, n) * pr))
    if (canvas.width !== cw || canvas.height !== ch) {
      atlas.dispose()
      canvas.width = cw
      canvas.height = ch
    }
    c.setTransform(pr, 0, 0, pr, 0, 0)
    c.clearRect(0, 0, cw / pr, ch / pr)
    c.textAlign = 'left'
    c.textBaseline = 'alphabetic'
    c.fillStyle = '#fff'
    const total = ch / pr
    cells = texts.map((t, i) => {
      const y = i * rowH
      c.font = nameFont(name)
      c.fillText(t.label, 1, y + name * 0.92)
      c.globalAlpha = 0.82
      c.font = valFont(val)
      c.fillText(t.value, 1, y + name * 1.12 + val * 0.95)
      c.globalAlpha = 1
      return {
        w: widths[i],
        h: rowH,
        u0: 0,
        u1: widths[i] / (cw / pr),
        v0: 1 - (y + rowH) / total,
        v1: 1 - y / total
      }
    })
    atlas.needsUpdate = true
  }
  paintAtlas()

  const labelGeom = new BufferGeometry()
  const labelPos = new Float32BufferAttribute(new Float32Array(MAX_TRAILS * 12), 3)
  const labelUv = new Float32BufferAttribute(new Float32Array(MAX_TRAILS * 8), 2)
  const labelHue = new Float32BufferAttribute(new Float32Array(MAX_TRAILS * 12), 3)
  const labelAlpha = new Float32BufferAttribute(new Float32Array(MAX_TRAILS * 4), 1)
  for (const a of [labelPos, labelUv, labelHue, labelAlpha]) a.setUsage(DynamicDrawUsage)
  labelGeom.setAttribute('position', labelPos)
  labelGeom.setAttribute('aUv', labelUv)
  labelGeom.setAttribute('aHue', labelHue)
  labelGeom.setAttribute('aAlpha', labelAlpha)
  {
    const idx: number[] = []
    for (let i = 0; i < MAX_TRAILS; i++)
      idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
    labelGeom.setIndex(idx)
    for (let i = 0; i < MAX_TRAILS; i++) {
      const c = mix3(HUES[Math.min(i, HUES.length - 1)], WHITE, i === 0 ? 0.68 : 0.5)
      for (let v = 0; v < 4; v++) labelHue.setXYZ(i * 4 + v, c[0], c[1], c[2])
    }
  }
  const labelMat = new ShaderMaterial({
    uniforms: { uAtlas: { value: atlas } },
    vertexShader: LABEL_VERT,
    fragmentShader: LABEL_FRAG,
    // The quads are written straight in NDC, where y is up, so the natural
    // reading order of their corners is clockwise - back-facing, and silently
    // culled. Nothing in a screenshot says "your labels are facing away".
    side: DoubleSide,
    blending: AdditiveBlending,
    transparent: true,
    depthTest: false,
    depthWrite: false
  })
  const labels = new Mesh(labelGeom, labelMat)
  labelGeom.drawRange.count = 0
  disposables.push(labelGeom, labelMat)

  const tieGeom = new BufferGeometry()
  const tiePos = new Float32BufferAttribute(new Float32Array(MAX_TRAILS * 6), 3)
  const tieCol = new Float32BufferAttribute(new Float32Array(MAX_TRAILS * 6), 3)
  tiePos.setUsage(DynamicDrawUsage)
  tieCol.setUsage(DynamicDrawUsage)
  tieGeom.setAttribute('position', tiePos)
  tieGeom.setAttribute('color', tieCol)
  const tieMat = new LineBasicMaterial({
    vertexColors: true,
    blending: AdditiveBlending,
    transparent: true,
    depthTest: false,
    depthWrite: false
  })
  const ties = new LineSegments(tieGeom, tieMat)
  tieGeom.drawRange.count = 0
  disposables.push(tieGeom, tieMat)

  const overlay = new Scene()
  overlay.add(ties)
  overlay.add(labels)
  const flat = new OrthographicCamera(-1, 1, 1, -1, -1, 1)
  ties.frustumCulled = false
  labels.frustumCulled = false

  // ---- camera
  const at = [0, 0, 0]
  const target = new Vector3()
  const head = new Vector3()
  const ahead = new Vector3()
  const poses = Array.from({ length: MAX_TRAILS }, () => new Vector3())

  const sAt = (i: number, u: number): number =>
    speeds[i] * u +
    (cruise - speeds[i]) * jInt(u) +
    surges[i] * surgeShape(u, slots[i], Math.max(1, n))
  const sizeUniforms = (): void => {
    const pr = renderer.getPixelRatio()
    U.uPr.value = pr
    U.uRes.value.set(Math.round(width * pr), Math.round(height * pr))
    U.uMargin.value = 26 * pr
    U.uTagMargin.value = 11 * pr
    camera.aspect = width / height
    // The pack sits right of centre; the tails run back behind the type.
    camera.setViewOffset(width, height, -0.02 * width, -0.02 * height, width, height)
    camera.updateProjectionMatrix()
  }
  sizeUniforms()

  /**
   * The slide's text lines in this canvas's CSS pixels, y down - and where
   * nothing can be measured, the whole text box instead.
   *
   * The fallback is not belt and braces. `still()` draws **once**: under
   * reduced motion a measurement that was not ready that frame is frozen into
   * the only picture there is, and a label landed across the caption.
   */
  const textBoxes = (): Box[] => {
    const c = renderer.domElement.getBoundingClientRect()
    const out: Box[] = []
    if (c.width > 0 && c.height > 0) {
      const sx = width / c.width
      const sy = height / c.height
      for (const r of lineRects()) {
        if (r === null) continue
        out.push({
          l: (r.left - c.left) * sx,
          t: (r.top - c.top) * sy,
          r: (r.right - c.left) * sx,
          b: (r.bottom - c.top) * sy
        })
      }
    }
    if (out.length === 0) {
      const b = ctx.textBox
      out.push({ l: b.left * width, t: b.top * height, r: b.right * width, b: b.bottom * height })
    }
    return out
  }

  const place = (t: number): void => {
    // The camera frames the heads themselves rather than a point on the ribbon.
    // Following `pathAt` instead left the pack sliding off frame wherever the
    // ribbon happened to climb: the shape of the path is not the shape of the
    // race, and only the heads say where the race is.
    let extent = 0
    if (n === 0) {
      pathAt(cruise * t, at)
      target.set(at[0], at[1] * 0.55, at[2] * 0.45)
    } else {
      target.set(0, 0, 0)
      for (let i = 0; i < n; i++) {
        headAt(i, t, head)
        poses[i].copy(head)
        target.add(head)
      }
      target.multiplyScalar(1 / n)
      for (let i = 0; i < n; i++) extent = Math.max(extent, poses[i].distanceTo(target))
    }
    // One smooth move, and it needs no easing curve: the field opens out
    // smoothly, so a distance read off how far apart it is pulls back smoothly
    // with it - close on the start line, wide once the standing is settled.
    const dist = 2.45 + 1.5 * extent
    camera.position.set(
      target.x - 0.26 * dist + 0.3 * Math.sin(0.085 * t),
      target.y + 0.17 * dist + 0.19 * Math.sin(0.061 * t + 1.2),
      target.z + dist + 0.3 * Math.sin(0.047 * t + 2.1)
    )
    camera.up.set(0, 1, 0)
    camera.lookAt(target)
    // A slow bank, so the ribbon is not always level.
    camera.rotateZ(0.1 * Math.sin(0.052 * t + 0.6))
    // `project` reads matrixWorldInverse, which only `render` refreshes - and the
    // labels are laid out before the render. Stale by a frame is a label that
    // trails its head; on the first frame it is identity, and every head reads
    // as behind the camera, which is a slide with no labels at all.
    camera.updateMatrixWorld()
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert()
    U.uCamX.value = target.x
  }

  /** Trail `i`'s head in world space, or a point `ds` further along its lane. */
  const headAt = (i: number, t: number, out: Vector3, ds = 0): void => {
    const s = sAt(i, t) + ds
    laneAt(s, laneY(i), at)
    out.set(at[0], at[1], at[2])
  }

  const boxes: (Box | null)[] = []
  /**
   * Per label, carried between frames: the eased direction of travel, where
   * its head and its own box were last frame. All of it is here so that
   * nothing about a label's placement can change by a step its head did not
   * take - see the notes in `layoutLabels`.
   */
  const mem = Array.from({ length: MAX_TRAILS }, () => ({
    dx: 1,
    dy: 0,
    live: false,
    hx: 0,
    hy: 0,
    l: 0,
    top: 0,
    lines: [] as (Way | null)[],
    pack: [] as (Way | null)[]
  }))
  let wasAt = 0
  const layoutLabels = (t: number, lines: readonly Box[]): void => {
    const alpha = Math.min(1, Math.max(0, (t - 0.9) / 0.7))
    const mT = 26
    const mB = 78
    const mL = 12
    const mR = 12
    boxes.length = 0
    // A label's box is a GL quad, so there is nothing in the DOM to sample: a
    // check that wants to know whether a label moved smoothly has to be handed
    // the numbers. `scripts/wrapped-hwlabel-check.ts` defines the array before
    // the bundle loads and reads it back; the app never defines it, so this is
    // one property read a frame.
    const probe = (window as ProbeWindow).__raceProbe
    const row = probe === undefined ? null : [t]
    probe?.push(row as number[])
    let quads = 0
    let tieN = 0
    for (let i = 0; i < n; i++) {
      headAt(i, t, head)
      head.project(camera)
      const cell = cells[i]
      const behind = head.z > 1 || !Number.isFinite(head.x) || cell === undefined || cell.w === 0
      if (behind || alpha <= 0) {
        boxes.push(null)
        row?.push(NaN, NaN, NaN, NaN, NaN, NaN)
        // Nothing to carry forward: a label that comes back is placed where it
        // belongs rather than crawling there from wherever it went.
        mem[i].live = false
        continue
      }
      const hx = (head.x * 0.5 + 0.5) * width
      const hy = (1 - (head.y * 0.5 + 0.5)) * height
      // The label goes *ahead* of the head, along the way it is travelling.
      // Everything behind a head is its own trail, and a label over a bundle of
      // white hairlines cannot be read; the road in front is always empty. It
      // is also never stacked above its head: the field bunches at the back
      // (90.2 h against 85.5 h is a real dead heat) and a label above another
      // would read as a standing the hours do not give.
      headAt(i, t, ahead, 0.4)
      ahead.project(camera)
      let dx = (ahead.x * 0.5 + 0.5) * width - hx
      let dy = (1 - (ahead.y * 0.5 + 0.5)) * height - hy
      const len = Math.hypot(dx, dy)
      const m = mem[i]
      if (len > 1 && ahead.z <= 1) {
        dx /= len
        dy /= len
      } else {
        // Where a lane runs nearly along the view axis the projected step is
        // too short to take a direction from, and this used to snap to +x - a
        // reversal in one frame, which swings the anchor below by the whole of
        // `2 * gap + cell.w`. Holding what it was heading for keeps it smooth.
        dx = m.dx
        dy = m.dy
      }
      // And ease it: a direction read off two projected points is noisy where
      // the step is short, and the noise is multiplied by `gap + cell.w / 2`
      // on its way into the anchor.
      const k = m.live ? 1 - Math.exp(-Math.min(0.25, Math.max(0, t - wasAt)) / 0.18) : 1
      let tx = (dx - m.dx) * k
      let ty = (dy - m.dy) * k
      // Easing on its own is not a bound: a frame that took 200 ms, or a
      // direction that swings most of the way round between two of them, still
      // moves it far in one step. Measured at 1150x700 before this: -0.97 to
      // 0.28 in one frame, which carried the anchor 55 px.
      const turn = Math.hypot(tx, ty)
      if (m.live && turn > MAX_TURN) {
        tx *= MAX_TURN / turn
        ty *= MAX_TURN / turn
      }
      m.dx += tx
      m.dy += ty
      const eased = Math.hypot(m.dx, m.dy)
      if (eased > 1e-3) {
        dx = m.dx / eased
        dy = m.dy / eased
      }
      const gap = Math.max(34, 0.021 * width)
      // Continuous in `dx`: `hx + gap` travelling right, `hx - gap - cell.w`
      // travelling left, sliding across the head in between. It branched on
      // `dx >= 0` until 12/04/2026, so a turn carrying `dx` through zero moved
      // the anchor by the label's entire width - 89 to 200 px, measured - in
      // one frame, at the moment the head itself was barely moving. That was
      // *"whenever the path has a turn the callout around it jerks"*.
      let l = hx + dx * gap - cell.w * (0.5 - 0.5 * dx)
      let top = hy + dy * gap - cell.h * 0.5
      const anchorL = l
      // The drawn position, not the anchor: it is carried between frames and
      // may travel toward the anchor at whatever speed its own head is
      // travelling, plus `FOLLOW`.
      //
      // This is what makes the three passes below continuous as well, and it
      // is the only thing that can. Each of them is a hard constraint, so
      // releasing one is a jump too: a label held below the headline snapped
      // back to its anchor the frame the anchor cleared the line on the other
      // side - 88 px measured, with the head moving 1.4 px. With the position
      // carried, a box that was clear of an obstacle last frame can only have
      // entered it by one step this frame, so clearing it exactly costs about
      // one step rather than the obstacle's whole height.
      const run = Math.hypot(hx - m.hx, hy - m.hy) + FOLLOW
      const away = Math.hypot(l - m.l, top - m.top)
      if (m.live && away > run) {
        l = m.l + ((l - m.l) * run) / away
        top = m.top + ((top - m.top) * run) / away
      }
      m.hx = hx
      m.hy = hy
      const fit = (): void => {
        l = Math.min(Math.max(l, mL), Math.max(mL, width - mR - cell.w))
        top = Math.min(Math.max(top, mT), Math.max(mT, height - mB - cell.h))
      }
      fit()
      // Off the slide's own text, the shallowest way out that stays in frame
      // (`clearOf`). This moved the label to the right of the line whenever
      // that fitted, which is a jump of the line's whole width for a label
      // arriving from the *left* of it.
      const room = (w: Way, rc: Box, pad: number): boolean =>
        w === 'r'
          ? rc.r + pad + cell.w <= width - mR
          : w === 'l'
            ? rc.l - pad - cell.w >= mL
            : w === 'd'
              ? rc.b + pad + cell.h <= height - mB
              : rc.t - pad - cell.h >= mT
      const ways: (Way | null)[] = []
      for (let pass = 0; pass < 2; pass++) {
        for (let j = 0; j < lines.length; j++) {
          const ln = lines[j]
          const box = { l, t: top, r: l + cell.w, b: top + cell.h }
          if (!hits(box, ln, 10)) continue
          const out = clearOf(box, ln, 10, WAYS, (w) => room(w, ln, 10), m.lines[j] ?? null, 'd')
          l = out.l
          top = out.t
          ways[j] = out.way
          fit()
        }
      }
      // Committed after both passes, not inside them: the first can move the
      // box clear and the second then sees no overlap, which would forget the
      // way out every frame and leave the hold doing nothing.
      for (let j = 0; j < lines.length; j++) m.lines[j] = ways[j] ?? null
      // And off each other. The leader is placed first and keeps its spot;
      // everyone behind it parts from it the way the two met, down for a tie,
      // so the pair separates by the depth they have grown into each other.
      //
      // This was down if down fitted and up if it did not, which is a jump of
      // `cell.h + 8` - 46 px at 1150x700, and 89 px where it crossed two,
      // measured - the frame two of them touch with their heads a pixel apart.
      const packWays: (Way | null)[] = []
      for (let pass = 0; pass < 4; pass++) {
        let moved = false
        for (let j = 0; j < boxes.length; j++) {
          const other = boxes[j]
          if (other === null || other === undefined) continue
          const box = { l, t: top, r: l + cell.w, b: top + cell.h }
          if (!hits(box, other, 5)) continue
          const out = clearOf(
            box,
            other,
            8,
            STACK,
            (w) => room(w, other, 8),
            m.pack[j] ?? null,
            'd'
          )
          l = out.l
          top = out.t
          packWays[j] = out.way
          fit()
          moved = true
        }
        if (!moved) break
      }
      for (let j = 0; j < boxes.length; j++) m.pack[j] = packWays[j] ?? null
      m.live = true
      m.l = l
      m.top = top
      const box = { l, t: top, r: l + cell.w, b: top + cell.h }
      boxes.push(box)
      // The anchor and the direction as well as the final box: a jump the head
      // did not make came either from the anchor or from the passes that clear
      // the text and each other, and the two are fixed in different places.
      row?.push(hx, hy, dx, anchorL, box.l, box.t)

      const x0 = (box.l / width) * 2 - 1
      const x1 = (box.r / width) * 2 - 1
      const y0 = 1 - (box.t / height) * 2
      const y1 = 1 - (box.b / height) * 2
      const v = quads * 4
      labelPos.setXYZ(v, x0, y0, 0)
      labelPos.setXYZ(v + 1, x1, y0, 0)
      labelPos.setXYZ(v + 2, x1, y1, 0)
      labelPos.setXYZ(v + 3, x0, y1, 0)
      labelUv.setXY(v, cell.u0, cell.v1)
      labelUv.setXY(v + 1, cell.u1, cell.v1)
      labelUv.setXY(v + 2, cell.u1, cell.v0)
      labelUv.setXY(v + 3, cell.u0, cell.v0)
      const c = mix3(HUES[i], WHITE, i === 0 ? 0.68 : 0.5)
      for (let k = 0; k < 4; k++) {
        labelHue.setXYZ(v + k, c[0], c[1], c[2])
        labelAlpha.setX(v + k, alpha)
      }
      quads++

      // A hairline from the head to the label, so a nudged label still pairs.
      const nx = Math.min(Math.max(hx, box.l), box.r)
      const ny = Math.min(Math.max(hy, box.t), box.b)
      if (Math.hypot(nx - hx, ny - hy) > 9) {
        const p = tieN * 2
        tiePos.setXYZ(p, (hx / width) * 2 - 1, 1 - (hy / height) * 2, 0)
        tiePos.setXYZ(p + 1, (nx / width) * 2 - 1, 1 - (ny / height) * 2, 0)
        tieCol.setXYZ(p, c[0] * 0.5 * alpha, c[1] * 0.5 * alpha, c[2] * 0.5 * alpha)
        tieCol.setXYZ(p + 1, c[0] * 0.2 * alpha, c[1] * 0.2 * alpha, c[2] * 0.2 * alpha)
        tieN++
      }
    }
    wasAt = t
    // The labels' own boxes, in the device pixels the shader works in, so a
    // trail passing in front of one is held down the way it is behind the slide's
    // own type. Set here because the boxes are only known once they are laid out.
    const pr = renderer.getPixelRatio()
    for (let i = 0; i < MAX_TRAILS; i++) {
      const b = boxes[i]
      if (b === undefined || b === null) U.uTag.value[i].set(-1e4, -1e4, -1e4, -1e4)
      else U.uTag.value[i].set(b.l * pr, (height - b.b) * pr, b.r * pr, (height - b.t) * pr)
    }
    labelGeom.drawRange.count = quads * 6
    tieGeom.drawRange.count = tieN * 2
    labelPos.needsUpdate = true
    labelUv.needsUpdate = true
    labelHue.needsUpdate = true
    labelAlpha.needsUpdate = true
    tiePos.needsUpdate = true
    tieCol.needsUpdate = true
  }

  /*
   * The three programs and ~87k vertices cost 183 ms to put together on the
   * first render - a visible hitch on a slide that has just arrived. Compiled
   * ahead, that lands off the frame budget instead. Until it resolves the
   * scene draws nothing, over the ground the host has already cleared to and
   * under the transition coming in; the deadline is the guarantee that a
   * driver without parallel compile, or a lost context, shows the race late
   * rather than never.
   */
  let ready = false
  const readyBy = performance.now() + 1500
  const compiled = (): void => {
    ready = true
  }
  warmUp(renderer, [
    [world, camera],
    [overlay, flat]
  ]).then(compiled, compiled)

  const draw = (t: number): void => {
    if (!ready && performance.now() < readyBy) return
    const roll = 0.09 * t
    U.uT.value = t
    U.uRoll.value = roll
    U.uBoost.value = 1.6 * Math.exp(-t * 4.5)
    // One measurement feeds both the cap and the label layout, so the shader
    // and the labels can never disagree about where the words are.
    const lines = textBoxes()
    const pr = renderer.getPixelRatio()
    for (let i = 0; i < 3; i++) {
      const b = lines[i]
      if (b === undefined) U.uLine.value[i].set(-1e4, -1e4, -1e4, -1e4)
      else U.uLine.value[i].set(b.l * pr, (height - b.b) * pr, b.r * pr, (height - b.t) * pr)
    }
    place(t)
    layoutLabels(t, lines)
    renderer.autoClear = false
    renderer.render(world, camera)
    renderer.render(overlay, flat)
    renderer.autoClear = true
  }

  let offset = 0
  let last = 0
  let pending = 0
  return {
    introMs: INTRO_MS,
    frame(t: number): void {
      last = t
      draw((t + offset) / 1000)
    },
    still(): void {
      // One frame is all there is under reduced motion: it cannot be skipped
      // while the compile is in flight, so it pays for the compile itself.
      ready = true
      draw(STILL_AT)
    },
    skipIntro(): void {
      offset = Math.max(offset, INTRO_MS + 700 - last)
    },
    resize(w: number, h: number): void {
      width = Math.max(1, w)
      height = Math.max(1, h)
      // Every label's carried position is in the old window's pixels, and
      // `FOLLOW` would walk it to the new one over a second and a half. A
      // resize is the one time a label should simply be where it belongs.
      for (const q of mem) q.live = false
      sizeUniforms()
      // Repainting the atlas is the only costly part; it waits for the drag to stop.
      window.clearTimeout(pending)
      pending = window.setTimeout(paintAtlas, 150)
    },
    dispose(): void {
      window.clearTimeout(pending)
      for (const d of disposables) d.dispose()
    }
  }
}
