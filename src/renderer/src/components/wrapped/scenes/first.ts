/**
 * `first`: fireworks over water, as a photograph of them would look.
 *
 * Reference: `refs/fireworks-over-water.jpg` and `refs/fireworks-long-exposure.jpg`.
 * Shells rise as thin trails and break one at a time, 0.85 s apart, never
 * together: peonies (some with a pistil inside), chrysanthemums with long
 * tails and yellow willows that hang and glitter, in all five hues. Every star
 * is a strand: its own path over the last fraction of a second, white-hot at
 * the head and the shell's hue behind it, bent down by drag and gravity. Each
 * break leaves a cloud of lit smoke made of faint dots that lingers and
 * drifts, and the whole sky is broken up in the lake below as rippling dashes.
 *
 * The slide opens the way a drone flying through the display sees it: for the
 * first half second it rides one shell's rocket up, tight enough that the
 * trail is the subject, and when that rocket reaches its apex and breaks it
 * pulls back and up in one continuous move until the whole show and the lake
 * are in frame. That is a 2D camera (`uCam`: a centre in wide-shot pixels and
 * a zoom) applied by `view()` to everything, so the whole scene moves
 * together; `droneCam` is the whole of its path.
 *
 * Everything else is placed by the vertex shader from the time alone, so a
 * frame costs the CPU a few uniforms. Stars burn long and shells come 0.85 s
 * apart, so four or more breaks overlap and the show fills the frame edge to
 * edge, the lake under all of it. Over the text the scene holds its own light
 * down to where the headline still reads, with a wide soft falloff and only
 * once the text is on screen; nothing is drawn dark behind the words.
 */
import {
  AdditiveBlending,
  DoubleSide,
  BufferAttribute,
  BufferGeometry,
  Camera,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Points,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4
} from 'three'
import { textLines } from '@shared/wrappedScenes/week'
import { capFor } from '../contrast'
import type { SceneContext, WrappedScene } from '../scene'

/**
 * How deep the scene's light piles on one pixel under a word: six additive
 * draws of thousands of overlapping strands, heads and motes, so a fragment
 * gets a twelfth of the budget and the core of a break lands on it. Both
 * numbers are read back out of the story check rather than reasoned about -
 * see `cap`.
 */
const STACK = 12
/** What that core piles up to out of the shader, which the multiply divides. */
const PILE = 3.2

/** Seconds: the drone shot and the pull-back, which the text waits for. */
const INTRO = 3.5
/**
 * Seconds the drone rides the rocket, and so also when the hero breaks and the
 * pull-back starts: *"change it to the first 500 ms to just following a
 * firework trail up into the sky, and only then does it zoom out during the
 * explosion"*. It only reads if the transition into this slide is off screen
 * by then: `match` takes 1000 ms, so the drone rides the trail unobstructed
 * for the last 500. If the move ever runs longer, raise this single number
 * and the rest of the shot - `PRE`, the handover, the pull-back's length -
 * follows it.
 */
export const CLIMB = 1.5
/** How far in the break is: the shell fills the frame at this zoom. */
const ZOOM = 4.2
/**
 * Where the climb opens, and what carries it. A drone that tracks the rocket
 * head exactly pins it in the middle of the screen, and then the only thing
 * moving is an almost empty night sky - the shot reads as a still photograph,
 * which was the first version of this and was the complaint about the version
 * before that. So the camera starts **below** the rocket and wider, with the
 * waterline near the bottom of frame and the whole trail standing on it, and
 * climbs to the apex: the shore falls out of the bottom, the head drifts down
 * into the middle as the rocket slows, and the push in to `ZOOM` grows
 * everything by half again on the way. Three readings of the same rise.
 */
const CLIMB_ZOOM = 2.6
/** The camera's height at the opening frame, as a share of the way to the apex. */
const CLIMB_FROM = 0.42
/** Seconds between shells. */
export const GAP = 0.85
/** Strand segments per star. */
const TRAIL = 20
/** Sparks trailing each rocket's burning head, and how far back they reach. */
const SPARKS = 40
const SPARK_LAG = 0.3
/** Where the far shore sits, as a fraction of the height from the top. */
export const HORIZON = 0.778
/** The lake holds the whole sky, squashed into its depth. */
const SQUASH = 0.36
/** Smoke dots per shell. */
const PUFF = 2600

const PEONY = 0
const CHRYS = 1
const WILLOW = 2
const ROCKET = 3

type Hue = 'pink' | 'cyan' | 'yellow' | 'orange' | 'cobalt'
export interface Plan {
  /** Across the frame, 0-1. */
  x: number
  /** Break height, as a fraction of the frame from the top. */
  y: number
  /** Break radius, in frame heights. */
  r: number
  kind: number
  hue: Hue
  tip: Hue
  /** Share of stars in an inner sphere of the tip colour. */
  pistil?: number
}
/**
 * The show, in launch order, across the whole sky: no part of the frame is
 * left for the words. Successive shells are spread so each break lands on its
 * own ground and no two neighbours share a hue. Break centres keep out of the
 * band the headline sits in on the left - a core there would be the one thing
 * the light cap could not hold down quietly - but the embers cross it freely.
 *
 * The last entry is the one the drone opens on (see HERO): the lowest of the
 * big shells and right of the type, so the pull-back is a move up and out
 * over the lake.
 *
 * **Launch order also decides what the drone sees.** Its window is a sixth of
 * the frame around the hero, and the shells launched just before the hero are
 * the ones still burning inside it: *"the right 55% of frame is one enormous
 * gold willow ... and the hero is a thin pink thread up the middle"*. So the
 * five entries before the last are all clear of that window - wide of it, or
 * high and compact enough that the whole bloom is above it - which moves no
 * break and changes only which shells are lit together. Reordering is also
 * the one thing that can clump the settled sky, so the order keeps the
 * alternation it had: no two neighbours of a hue, each break on its own
 * ground, and - over the whole loop, weighted by how much light each shell is
 * still giving off - never less than a sixth of the sky in any third of the
 * frame. A left-or-right test was not enough: it passed an order whose
 * settled sky put three bright shells in the right third and a remnant in the
 * other two.
 *
 * **Every `y` here clears `shellFloor`**, which is where that shell's lowest
 * ember ends up. A bloom that reaches past the shore meets its own reflection
 * coming the other way and the two fuse into one mass straddling the
 * waterline - *"the 'bloom' literally goes over the water"*. The low bursts
 * the user likes are kept: five shells break in the bottom half of the frame
 * and each sits as low as its own physics allows, no higher.
 * `scripts/wrapped-check.ts` holds every entry to it.
 */
export const SHOW: Plan[] = [
  { x: 0.55, y: 0.13, r: 0.12, kind: CHRYS, hue: 'cyan', tip: 'cyan' },
  { x: 0.17, y: 0.14, r: 0.15, kind: PEONY, hue: 'pink', tip: 'yellow', pistil: 0.3 },
  { x: 0.5, y: 0.5, r: 0.14, kind: CHRYS, hue: 'cyan', tip: 'cobalt' },
  { x: 0.93, y: 0.54, r: 0.12, kind: PEONY, hue: 'cobalt', tip: 'cyan', pistil: 0.3 },
  { x: 0.88, y: 0.21, r: 0.15, kind: PEONY, hue: 'orange', tip: 'yellow', pistil: 0.35 },
  { x: 0.64, y: 0.25, r: 0.11, kind: WILLOW, hue: 'yellow', tip: 'orange' },
  { x: 0.22, y: 0.26, r: 0.22, kind: PEONY, hue: 'pink', tip: 'yellow', pistil: 0.3 },
  { x: 0.8, y: 0.37, r: 0.15, kind: CHRYS, hue: 'yellow', tip: 'pink' },
  { x: 0.63, y: 0.3, r: 0.17, kind: PEONY, hue: 'cyan', tip: 'pink', pistil: 0.3 },
  { x: 0.97, y: 0.33, r: 0.14, kind: PEONY, hue: 'orange', tip: 'pink', pistil: 0.3 },
  { x: 0.1, y: 0.48, r: 0.16, kind: CHRYS, hue: 'pink', tip: 'cyan' },
  { x: 0.46, y: 0.12, r: 0.11, kind: CHRYS, hue: 'orange', tip: 'yellow' },
  { x: 0.34, y: 0.48, r: 0.16, kind: CHRYS, hue: 'cobalt', tip: 'cyan' },
  { x: 0.7, y: 0.12, r: 0.13, kind: WILLOW, hue: 'yellow', tip: 'orange' },
  { x: 0.07, y: 0.28, r: 0.13, kind: CHRYS, hue: 'cobalt', tip: 'cyan' },
  { x: 0.72, y: 0.46, r: 0.2, kind: PEONY, hue: 'pink', tip: 'yellow', pistil: 0.3 }
]
/** The shell the drone shot opens on: the last launched, so it breaks at t=0. */
const HERO = SHOW.length - 1
const CYCLE = SHOW.length * GAP
/** Drag, gravity (frame heights per s squared), strand length (s), life (s). */
const PHYS: Record<number, [number, number, number, number]> = {
  [PEONY]: [2.6, 0.03, 9, 8.0],
  [CHRYS]: [2.2, 0.028, 9, 8.5],
  [WILLOW]: [1.2, 0.07, 9, 7.0]
}
const RISE = 1.15
const launchAt = (i: number): number => 0.1 + i * GAP

/** The fastest star's share of the radius: `speed` in the star loop, at most. */
const SPREAD = 1.05
/** The longest-lived star's share of its kind's life: `lifeShare`, at most. */
const SHARE = 1.1
/** The wobble the vertex shader adds to a break's height each round. */
const JITTER = 0.01
/**
 * How far below its break a shell's lowest ember ends up, in frame heights -
 * which is what `SHOW`'s heights have to clear. Not the radius alone: the
 * sphere is only the straight-down star's share of it, and gravity carries
 * that star on falling for the rest of its life. For a willow, whose gravity
 * is the highest of the three kinds, the droop is most of the number.
 *
 * The two terms are the vertex shader's `starAt` read at the last instant any
 * star is still alive - `aDir.y * sp * e` with `sp = r * drag`, and the
 * gravity term - so the floor cannot drift from the physics it describes.
 */
export function shellFloor(s: Plan): number {
  return shellFall(s, PHYS[s.kind][3] * SHARE)
}
/**
 * How far below its break a shell's lowest ember has reached at age `tau` -
 * the sphere plus the droop, the same sum as above read earlier. The drone
 * shot needs it at an age: a shell that will eventually hang past the
 * waterline is still a tight ball a second after it breaks.
 */
export function shellFall(s: Plan, tau: number): number {
  const [drag, grav] = PHYS[s.kind]
  const e = (1 - Math.exp(-drag * tau)) / drag
  return SPREAD * s.r * drag * e + (grav * (tau - e)) / drag + JITTER
}

/**
 * The clock when the slide opens: whatever puts HERO's break at `CLIMB`. The
 * rocket is already in the air when the slide appears and reaches its apex,
 * where it breaks, half a second later. That lands most of a cycle in, so the
 * earlier shells are burning behind the one the drone is riding and the wide
 * shot the pull-back arrives at is a full sky rather than three lonely breaks.
 */
const PRE = launchAt(HERO) + RISE - CLIMB
/** The still under reduced motion: a moment with several breaks hanging at once. */
const STILL_AT = 15.5

const smooth = (k: number): number => k * k * (3 - 2 * k)
const clamp01 = (k: number): number => Math.min(1, Math.max(0, k))
/** The pull-back's progress at `t` ms, 0 at the break and 1 wide. */
export const plannedProgress = (t: number): number =>
  smooth(clamp01((t / 1000 - CLIMB) / (INTRO - CLIMB)))

/**
 * The drone camera at `t` seconds: what sits at the centre of the screen, in
 * wide-shot pixels, and the zoom. `e` is the pull-back's progress.
 *
 * Until the break it climbs from `CLIMB_FROM` of the way up to the apex and
 * pushes in from `CLIMB_ZOOM` to `ZOOM`, both on one `smooth`. It lags the
 * rocket rather than tracking it: the rocket's own rise decelerates into its
 * apex while this does not, so the head drifts down the frame instead of
 * sitting nailed to the middle of it, and arrives in the middle exactly as it
 * breaks. `smooth` is flat at 1, so the camera is at the apex, at `ZOOM`, and
 * at rest when the pull-back takes over - and the pull-back leaves with
 * `smooth`'s own zero slope too, so the two halves meet in the same place at
 * the same speed. A kink there is what the user meant by jerky, and it is the
 * thing this gets right.
 */
export function droneCam(
  t: number,
  e: number,
  width: number,
  height: number
): [number, number, number] {
  const hero = SHOW[HERO]
  if (t < CLIMB) {
    const s = smooth(clamp01(t / CLIMB))
    const up = CLIMB_FROM + (1 - CLIMB_FROM) * s
    return [
      hero.x * width,
      (HORIZON + (hero.y - HORIZON) * up) * height,
      ZOOM * Math.pow(CLIMB_ZOOM / ZOOM, 1 - s)
    ]
  }
  return [
    (hero.x + (0.5 - hero.x) * e) * width,
    (hero.y + (0.5 - hero.y) * e) * height,
    Math.pow(ZOOM, 1 - e)
  ]
}

let seed = 20260102
const rnd = (): number => {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const gauss = (): number => {
  let u = 0
  while (!u) u = rnd()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185 * rnd())
}
type Rgb = [number, number, number]
/** sRGB numbers: these shaders write straight to the screen. */
const rgb = (hex: string): Rgb =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb

/** Shared GLSL: the clock, the frame and the light cap over the type. */
const COMMON = /* glsl */ `
  uniform float uTime, uPR, uMirror, uCapK;
  uniform vec2 uRes;
  uniform vec4 uLine[3];  // the three text lines, device px, y up (placeRects)
  uniform vec3 uCeil;     // what the whole scene may write under each, 0-1
  uniform vec3 uDim;      // and what its light is multiplied by there
  uniform vec3 uCam;      // what sits at the centre of the screen, in wide-shot pixels, and the zoom
  float hash(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
  float hash2(vec2 p) { return hash(p.x * 17.0 + p.y * 289.0); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
  }
  /*
   * Flying in magnifies everything, and additive light that grows with the
   * square of the zoom saturates the whole frame to white. A star keeps its
   * total light instead: a little bigger, correspondingly dimmer, so the
   * close-up reads as separate embers rather than a flare.
   */
  float zoomSize() { return pow(uCam.z, 0.4); }
  float zoomDim() { return 1.0 / sqrt(uCam.z); }
  // The drone camera. Everything that reaches the screen goes through this.
  vec4 view(vec2 px) {
    vec2 q = (px - uCam.xy) * uCam.z + 0.5 * uRes;
    return vec4(q.x / uRes.x * 2.0 - 1.0, 1.0 - q.y / uRes.y * 2.0, 0.0, 1.0);
  }
  // World: x in frame heights from the left, y in frame heights above the shore.
  vec4 clip(vec2 w) {
    float hz = ${HORIZON.toFixed(3)} * uRes.y;
    vec2 px = vec2(w.x * uRes.y, hz - w.y * uRes.y);
    if (uMirror > 0.5) {
      float below = w.y * uRes.y * ${SQUASH.toFixed(2)};
      float deep = below / ((1.0 - ${HORIZON.toFixed(3)}) * uRes.y);
      px.y = hz + below;
      px.x += sin(below * mix(0.6, 0.18, deep) + uTime * 1.9 + w.x * 9.0) * (2.0 + 12.0 * deep);
    }
    return view(px);
  }`
const CAP = /* glsl */ `
  // Over the words the scene's own light is held down, over a falloff several
  // times wider than the holding is deep, because a short one reads as a box.
  float boxIn(vec2 p, vec4 b, float soft) {
    vec2 d = max(b.xy - p, p - b.zw);
    return 1.0 - smoothstep(-2.0, soft, max(d.x, d.y));
  }
  vec3 cap(vec3 c) {
    vec2 p = vec2(gl_FragCoord.x, uRes.y * uPR - gl_FragCoord.y) / uPR;
    vec2 r = uRes;
    /*
     * What the words sit on is the *sum* of everything drawn there, and this
     * scene is six additive draws of thousands of overlapping strands and
     * heads. So a ceiling on a fragment cannot bound it: one ceiling of 0.1
     * over the whole text box left the pink headline on a mid grey, 1.00:1,
     * and dropping that ceiling to a line's own budget still left 2.2:1 in
     * the core of the one shell that breaks on the words, where fifty strands
     * each write their allowance.
     *
     * Two things together, in this order. **A multiply**, which an additive
     * pile obeys exactly - dim every contribution by a fifth and the pile is
     * a fifth - so the strands stay strands and only go quiet; the factor is
     * the line's budget over what a break's core actually piles up to
     * (uDim). Then **the ceiling**, which catches whatever a brighter break
     * than that one would still write.
     *
     * The budget is the grey that line's colour holds 4.5:1 against, less the
     * night underneath, and a fragment may write a STACKth of it. Per line,
     * not per box: the box is a third of the frame and holding all of it this
     * far down would be a hole in the show. uCapK: nothing is held down while
     * the drone shot runs, since there are no words yet to protect.
     */
    float soft = max(110.0, 0.12 * uRes.y) * uPR;
    for (int i = 0; i < 3; i++) {
      vec2 d = max(uLine[i].xy - gl_FragCoord.xy, gl_FragCoord.xy - uLine[i].zw);
      float w = (1.0 - smoothstep(0.0, soft, length(max(d, vec2(0.0))))) * uCapK;
      vec3 q = c * mix(1.0, uDim[i], w);
      c = mix(q, min(q, vec3(uCeil[i] / ${STACK.toFixed(1)})), w);
    }
    float btn = max(max(boxIn(p, vec4(0.015, 0.915, 0.095, 0.985) * r.xyxy, 18.0),
                        boxIn(p, vec4(0.9, 0.915, 0.985, 0.985) * r.xyxy, 18.0)),
                    max(boxIn(p, vec4(0.46, 0.925, 0.54, 0.975) * r.xyxy, 18.0),
                        boxIn(p, vec4(0.935, 0.02, 0.995, 0.075) * r.xyxy, 18.0)));
    return mix(c, min(c, vec3(0.25)), btn);
  }
  // The lake breaks every reflection into rippling dashes.
  float water(float strength) {
    if (uMirror < 0.5) return 1.0;
    vec2 p = gl_FragCoord.xy / uPR;
    float deep = clamp((p.y < 0.0 ? 0.0 : (uRes.y * (1.0 - ${HORIZON.toFixed(3)}) - p.y)) / (uRes.y * (1.0 - ${HORIZON.toFixed(3)})), 0.0, 1.0);
    float n = vnoise(vec2(p.x / (14.0 + 40.0 * deep) + uTime * 0.15, p.y / (1.0 + 2.4 * deep) - uTime * 1.3));
    return smoothstep(0.36, 0.5, n) * strength * (1.0 - 0.6 * deep);
  }`

/** A star's position: drag and gravity, integrated, so the strand droops. */
const STAR = /* glsl */ `
  attribute vec4 aShell;  // launch, kind, life, seed
  attribute vec3 aApex;   // x (0-1 of width), height above the shore, radius (frame heights)
  attribute vec3 aDir;    // projected unit direction times speed share; z = 1 for a pistil star
  attribute vec4 aPhys;   // drag, gravity, strand length, life share
  attribute vec3 aHue;
  attribute vec3 aTip;
  float vis; float tl; float roundN;
  vec2 apex;
  void clock() {
    float since = uTime - aShell.x;
    roundN = floor(since / ${CYCLE.toFixed(1)});
    tl = since < 0.0 ? -1.0 : since - roundN * ${CYCLE.toFixed(1)};
    // Only the height wanders between rounds. A sideways wobble as well put
    // the hero's apex up to 28 px off the frame's centre at the drone's zoom,
    // and the camera cannot follow it: it is drawn from the table, while this
    // is a hash the GPU rolls. A break's own ground is its x in SHOW.
    apex = vec2(aApex.x * uRes.x / uRes.y, aApex.y + 0.02 * (hash(roundN * 3.7 + aShell.w) - 0.5));
  }
  vec2 rocketAt(float s) {
    float k = clamp(s / ${RISE.toFixed(2)}, 0.0, 1.0);
    vec2 from = vec2(apex.x + 0.03 * (hash(aShell.w + 1.0) - 0.5), 0.0);
    vec2 p = mix(from, apex, 1.0 - (1.0 - k) * (1.0 - k));
    p.x += sin(s * 21.0 + aShell.w) * 0.0015 * (1.0 - k);
    return p;
  }
  vec2 starAt(float tau) {
    float k = aPhys.x;
    float e = (1.0 - exp(-k * tau)) / k;
    float sp = aApex.z * k * (aDir.z > 0.5 ? 0.45 : 1.0);
    return apex + aDir.xy * sp * e - vec2(0.0, aPhys.y * (tau - e) / k);
  }
  vec2 at(float s) { return aShell.y > 2.5 ? rocketAt(s) : starAt(s); }`

const STRAND_VERT = /* glsl */ `
  ${COMMON}
  ${STAR}
  attribute vec2 aStrip;  // segment index 0..TRAIL, side -1/1
  varying vec3 vC; varying float vSide;
  void main() {
    clock();
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vC = vec3(0.0); vSide = aStrip.y;
    bool rocket = aShell.y > 2.5;
    // A rocket's shower is points only: the strand is the trail itself.
    if (rocket && aDir.z > 1.5) return;
    float head = rocket ? tl : tl - ${RISE.toFixed(2)};
    float life = aShell.z * aPhys.w;
    if (tl < 0.0 || head < 0.0 || (rocket && head > ${RISE.toFixed(2)}) || (!rocket && head > life)) return;
    float u = aStrip.x / ${TRAIL.toFixed(1)};
    // A long exposure: the strand runs back along the star's own path, from
    // part way out (a chrysanthemum from near the break) to the head.
    float from = aShell.y < 0.5 ? 0.42 : aShell.y < 1.5 ? 0.1 : 0.2;
    // from a share of the way out along the path, which is a fixed time under drag
    float sFrom = -log(1.0 - from) / aPhys.x;
    // A rocket's exposure runs most of its rise. It was a third of a second,
    // which is a long streak while the rocket is fast and collapses to a stub
    // as it slows into its apex - so the drone shot, which watches exactly
    // that last stretch, had nothing to follow. In the wide shot the two are
    // indistinguishable: a rocket is a few pixels there either way.
    float span = rocket ? 0.8 : clamp(head - sFrom, 0.0, aPhys.z);
    float dt = span / ${TRAIL.toFixed(1)};
    float s0 = max(head - aStrip.x * dt, 0.0);
    float s1 = max(s0 - max(dt, 0.004), 0.0);
    vec2 pa = at(s0), pb = at(s1);
    vec2 d = (pa - pb) * uRes.y; float len = length(d);
    d = len > 1e-4 ? d / len : vec2(0.0, 1.0);
    float age = head / life;
    // Widths are in frame heights, so the camera magnifies them: zoomDim
    // leaves a star growing as the square root of the zoom, which is what
    // keeps a close-up reading as separate embers rather than a flare. A
    // rocket is the opposite problem - it is the subject of the drone shot
    // and came out a 3 px hairline there, *"a thin pink thread up the
    // middle"* - so it does not fade at all with the zoom and grows with it
    // outright: 1.4 px in the wide shot, which is unchanged, against 6 px at
    // the drone's opening and 10 px as it closes in.
    float wide = (uRes.y / 900.0) * (rocket ? 0.7 / zoomDim() : zoomDim() * mix(1.05, 0.5, u) * (aShell.y > 1.5 ? 0.85 : 1.0));
    vec2 n = vec2(-d.y, d.x) * aStrip.y * wide / uRes.y;
    if (uMirror > 0.5) n *= 1.7;
    gl_Position = clip(pa + n);
    // white-hot at the head, the hue behind it, the tip colour as it burns out
    vec3 hot = mix(aHue, vec3(1.0, 0.97, 0.92), 0.8);
    vec3 body = mix(aHue, aTip, smoothstep(0.45, 0.95, age) * 0.8 + aDir.z * 0.9);
    vec3 c = mix(hot, body, smoothstep(0.0, 0.22 + 0.4 * age, u));
    // the exposure forgets: older stretches of a strand fade, so a late strand is its recent droop
    float fade = aShell.y < 0.5 ? 2.2 : aShell.y < 1.5 ? 3.0 : 0.95;
    // the whole strand goes out with its star, a little before the head does,
    // so a star that has burned out leaves no headless tail behind
    float b = exp(-(head - s0) / fade) * (1.0 - 0.5 * u) * (1.0 - smoothstep(0.42, 0.82, age));
    b *= 1.0 - smoothstep(0.3, 0.8, age) * u;
    b *= 1.0 + 2.5 * exp(-head * 14.0);
    if (aShell.y > 1.5 && aShell.y < 2.5) {
      // willow: yellow strands that glitter as they hang
      b *= 0.55 + 1.3 * step(0.72, hash(aStrip.x * 13.1 + aShell.w * 0.37 + aDir.x * 91.0 + floor(uTime * 14.0)));
    }
    if (rocket) {
      c = mix(aHue, vec3(1.0), 0.7);
      // The exposure keeps a floor along a rocket's trail rather than fading
      // it to nothing a third of the way down: the climb is the one shot where
      // the trail *is* the subject, and a line standing on the water reads
      // where a bright tip with nothing under it does not.
      b = (0.3 + 0.7 * pow(1.0 - u, 2.0)) * 0.9 * (0.6 + 0.8 * hash(aStrip.x + floor(uTime * 30.0)));
    }
    if (rocket && s0 <= 0.0 && aStrip.x > 0.5) b = 0.0;
    vC = c * b * 1.9 * zoomDim();
  }`
const STRAND_FRAG = /* glsl */ `
  ${COMMON}
  ${CAP}
  varying vec3 vC; varying float vSide;
  void main() {
    float a = 1.0 - smoothstep(0.35, 1.0, abs(vSide));
    gl_FragColor = vec4(cap(vC * a * water(0.5)), 1.0);
  }`

const HEAD_VERT = /* glsl */ `
  ${COMMON}
  ${STAR}
  varying vec3 vC;
  void main() {
    clock();
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; vC = vec3(0.0);
    bool rocket = aShell.y > 2.5;
    float head = rocket ? tl : tl - ${RISE.toFixed(2)};
    float life = aShell.z * aPhys.w;
    if (tl < 0.0 || head < 0.0 || (rocket && head > ${RISE.toFixed(2)}) || (!rocket && head > life)) return;
    if (rocket) {
      // The burning head of a rocket, and the shower of sparks falling behind
      // it. A rising shell used to be a strand with nothing at the end of it,
      // which in the wide shot is a hairline nobody looks at and in the drone
      // shot left the slide's own subject dimmer than the chrysanthemum
      // hanging behind it. In real footage a rising shell is a bright head
      // with embers coming off it, so that is what this is: dots, never a
      // glow patch. The direction attribute carries how far back a spark sits
      // and which way it leaves the trail; the head is the one with both zero.
      bool spark = aDir.z > 1.5;
      float back = aDir.y * ${SPARK_LAG};
      float s = head - back;
      if (s <= 0.0) return;
      // A spark leaves the trail sideways and sinks as it cools, so the
      // shower widens downward instead of tracing the trail twice.
      gl_Position = clip(at(s) + vec2(aDir.x * 0.022 * aDir.y, -0.03 * aDir.y * aDir.y));
      float heat = (1.0 - aDir.y) * (1.0 - aDir.y);
      vC = mix(aHue, vec3(1.0), spark ? 0.75 : 0.8)
        * (0.8 + 0.4 * hash(floor(uTime * 30.0) + aShell.w + aDir.x * 37.0))
        * (spark ? 1.7 * (0.35 + 0.65 * heat) : 1.0) * zoomDim();
      gl_PointSize = (spark ? 4.2 * (0.5 + 0.5 * heat) : 7.0) * uPR * uRes.y / 900.0 * (uMirror > 0.5 ? 1.9 : 1.0) * zoomSize();
      return;
    }
    float age = head / life;
    gl_Position = clip(at(head));
    float flick = aShell.y > 1.5 ? 0.5 + hash(aDir.x * 71.0 + floor(uTime * 18.0)) : 1.0;
    vC = mix(mix(aHue, vec3(1.0), 0.75), aTip, 0.5 * age) * (1.0 - smoothstep(0.5, 1.0, age)) * flick;
    gl_PointSize = (aShell.y > 1.5 ? 4.0 : 5.5) * (1.0 + 1.5 * exp(-head * 6.0)) * uPR * uRes.y / 900.0 * (uMirror > 0.5 ? 1.9 : 1.0) * zoomSize();
    if (uMirror > 0.5) vC = mix(vC, aHue * min(0.8, max(vC.r, max(vC.g, vC.b))), 0.75);
    vC *= zoomDim();
  }`
const HEAD_FRAG = /* glsl */ `
  ${COMMON}
  ${CAP}
  varying vec3 vC;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0; float d = dot(p, p); if (d > 1.0) discard;
    // in the lake a head is a vertical shimmer of its own colour
    if (uMirror > 0.5) d = p.x * p.x * 0.9 + p.y * p.y * 0.08;
    float core = exp(-d * 14.0) * 1.2 + exp(-d * 3.5) * 0.25;
    gl_FragColor = vec4(cap(vC * core * water(0.42)), 1.0);
  }`

/** Lit smoke: faint dots round each break, flaring with it and lingering. */
const SMOKE_VERT = /* glsl */ `
  ${COMMON}
  attribute vec4 aShell;  // launch, radius, life, seed
  attribute vec2 aApex;
  attribute vec3 aOff;    // offset in radii, size
  attribute vec3 aHue;
  varying vec3 vC;
  void main() {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; vC = vec3(0.0);
    float since = uTime - aShell.x;
    float roundN = floor(since / ${CYCLE.toFixed(1)});
    float tl = since < 0.0 ? -1.0 : since - roundN * ${CYCLE.toFixed(1)};
    float tau = tl - ${RISE.toFixed(2)};
    if (tl < 0.0 || tau < 0.0 || tau > 9.0) return;
    vec2 apex = vec2(aApex.x * uRes.x / uRes.y, aApex.y + 0.02 * (hash(roundN * 3.7 + aShell.w) - 0.5));
    float grow = 1.0 - exp(-tau * 1.6);
    vec2 p = apex + aOff.xy * aShell.y * (0.35 + 0.75 * grow + 0.04 * tau) + vec2(0.012, 0.004) * tau;
    gl_Position = clip(p);
    float lit = 0.9 * exp(-tau * 1.4) + 0.16 * (1.0 - smoothstep(2.0, 9.0, tau));
    vC = mix(aHue, vec3(1.0), 0.15) * lit * smoothstep(0.0, 0.15, tau) * zoomDim() / uCam.z;
    gl_PointSize = aOff.z * uPR * uRes.y / 900.0 * zoomSize();
  }`
const SMOKE_FRAG = /* glsl */ `
  ${COMMON}
  ${CAP}
  varying vec3 vC;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0; float d = dot(p, p); if (d > 1.0) discard;
    gl_FragColor = vec4(cap(vC * exp(-d * 3.0) * 0.85), 1.0);
  }`

/** The shore lights and the glints on the lake, lit by whatever is burning. */
const LAKE_VERT = /* glsl */ `
  ${COMMON}
  attribute vec4 aLake;   // x (0-1), depth below the shore (0-1), kind (0 glint, 1 light, 2 light's reflection), seed
  attribute vec3 aHue;
  uniform vec4 uB[4];     // burst x (0-1), intensity
  uniform vec3 uBC[4];
  varying vec3 vC; varying float vDash;
  void main() {
    float hz = ${HORIZON.toFixed(3)} * uRes.y;
    float y = hz + aLake.y * (uRes.y - hz);
    vec2 px = vec2(aLake.x * uRes.x, y);
    vec3 c;
    if (aLake.z < 0.5) {
      c = vec3(0.0);
      for (int i = 0; i < 4; i++) {
        float dx = (aLake.x - uB[i].x) / (0.05 + 0.1 * aLake.y);
        c += uBC[i] * uB[i].y * exp(-dx * dx);
      }
      float tw = step(0.62, vnoise(vec2(aLake.x * 90.0 + uTime * 0.6, aLake.y * 60.0 - uTime * 2.2)));
      c *= tw * (1.6 - 0.8 * aLake.y) * aHue;
      px.x += sin(aLake.y * 40.0 + uTime * 1.7) * 3.0;
      vDash = 5.0 + 12.0 * aLake.y;
    } else {
      float tw = 0.75 + 0.25 * sin(uTime * (1.0 + 2.0 * aLake.w) + aLake.w * 40.0);
      c = aHue * tw;
      if (aLake.z > 1.5) { c *= 0.4 * (1.0 - aLake.y * 12.0) * step(0.4, vnoise(vec2(aLake.w * 50.0, y * 0.6 - uTime * 2.0))); px.x += sin(y * 0.5 + uTime * 2.0) * 1.5; }
      vDash = aLake.z > 1.5 ? 4.5 : 3.0;
    }
    gl_Position = view(px);
    vC = c;
    gl_PointSize = vDash * uPR;
  }`
const LAKE_FRAG = /* glsl */ `
  ${COMMON}
  ${CAP}
  varying vec3 vC; varying float vDash;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float h = vDash > 2.5 ? 7.0 : 1.0;
    float d = p.x * p.x + p.y * p.y * h * h;
    if (d > 1.0) discard;
    gl_FragColor = vec4(cap(vC * (1.0 - d)), 1.0);
  }`

export default function first(ctx: SceneContext): WrappedScene {
  const { renderer, palette } = ctx
  let width = ctx.width
  let height = ctx.height
  const hue = (h: Hue): Rgb => rgb(palette.hues[h])
  /*
   * What the whole scene may write under each line, as a value these shaders
   * output: the brightest grey that line's colour holds 4.5:1 against, less
   * the night it is already standing on. Pink leaves 0.09 of that, which is
   * why a firework crossing the headline has to go so quiet; the caption's
   * near-white leaves 0.33 and keeps the show nearly intact under it. The
   * floor is there so a dark headline colour can never ask for black.
   */
  const night = Math.max(...rgb(palette.background))
  const ceil = (hex: string, opacity: number): number =>
    Math.max(0.02, Math.pow(capFor(hex, opacity), 1 / 2.2) - night)
  const ceiling = new Vector3(
    ceil(palette.headline, 1),
    ceil(palette.text, 1),
    ceil(palette.text, 0.75)
  )
  /*
   * And how far the light is turned down to get there: a line's budget over
   * what the scene piles up at the core of a break. PILE is measured, not
   * guessed: it is what the story check reads back out of the core of the
   * shell that breaks on the headline, which is the brightest thing in the
   * show that ever lands on a word. Halve it and that core returns.
   */
  const dimming = new Vector3(...ceiling.toArray().map((c) => Math.min(1, c / PILE)))
  // Cobalt is too dark to burn on night alone: lifted toward cyan, still blue.
  const shellColour = (h: Hue): Rgb => {
    const c = hue(h)
    if (h !== 'cobalt') return c
    const cy = hue('cyan')
    return c.map((v, i) => Math.min(1, (v * 0.75 + cy[i] * 0.25) * 1.35)) as Rgb
  }

  const U = {
    uTime: { value: 0 },
    uPR: { value: renderer.getPixelRatio() },
    uRes: { value: new Vector2(width, height) },
    uLine: { value: [0, 1, 2].map(() => new Vector4(-1e4, -1e4, -1e4, -1e4)) },
    uCeil: { value: ceiling },
    uDim: { value: dimming },
    uMirror: { value: 0 },
    uCapK: { value: 0 },
    uCam: { value: new Vector3(0, 0, 1) },
    uB: { value: [0, 1, 2, 3].map(() => new Vector4()) },
    uBC: { value: [0, 1, 2, 3].map(() => new Vector3()) }
  }
  /*
   * Where the words are, in gl_FragCoord's own frame.
   *
   * Measured from the slide's text at main.css's sizes, not from the elements:
   * under prefers-reduced-motion the host draws **one** still frame, and it
   * draws it before the text has mounted, so a scene that reads the DOM is
   * capping nothing on the only frame anybody sees. That is what this was,
   * and the headline measured 1.00:1 over a sixth of its glyphs there while
   * the live story passed.
   *
   * textLines pads each line by 2.5% of the width to its right and 1.2% of
   * the height above and below; that padding is given back here, so the
   * holding is at the line itself and the clearance becomes the first part of
   * the falloff.
   */
  const measureCanvas = document.createElement('canvas').getContext('2d')
  const sizeUniforms = (): void => {
    U.uRes.value.set(width, height)
    const pr = renderer.getPixelRatio()
    const lines =
      measureCanvas === null
        ? null
        : textLines(ctx.slide, width, height, (text, font) => {
            measureCanvas.font = font
            return measureCanvas.measureText(text).width
          })
    const box = ctx.textBox
    const rects = (lines ?? []).map((k) => ({
      l: k.l,
      t: Math.min(k.t + 0.012 * height, (k.t + k.b) / 2),
      r: Math.max(k.r - 0.025 * width, k.l + 1),
      b: Math.max(k.b - 0.012 * height, (k.t + k.b) / 2)
    }))
    // Nothing measurable - the box, as it was before the lines were measured.
    if (rects.length === 0 || rects.length > 3) {
      rects.length = 0
      rects.push({
        l: box.left * width,
        t: box.top * height,
        r: box.right * width,
        b: box.bottom * height
      })
    }
    U.uLine.value.forEach((v, i) => {
      const k = rects[i]
      if (k === undefined) v.set(-1e4, -1e4, -1e4, -1e4)
      else v.set(k.l * pr, (height - k.b) * pr, k.r * pr, (height - k.t) * pr)
    })
  }
  sizeUniforms()
  // Archivo may arrive after the first measure: lay the lines out again with it.
  let alive = true
  Promise.all([500, 600, 700, 900].map((w) => document.fonts?.load(`${w} 24px Archivo`)))
    .then(() => {
      if (alive) sizeUniforms()
    })
    .catch(() => {})

  // --- the stars of every shell, and each shell's rocket ---
  seed = 20260102
  const st: Record<string, number[]> = {
    aShell: [],
    aApex: [],
    aDir: [],
    aPhys: [],
    aHue: [],
    aTip: []
  }
  const sm: Record<string, number[]> = { aShell: [], aApex: [], aOff: [], aHue: [] }
  SHOW.forEach((s, i) => {
    const [drag, grav, strand, life] = PHYS[s.kind]
    const lift = HORIZON - s.y // break height above the shore
    const id = i * 13.7 + 3.1
    const body = shellColour(s.hue)
    const tip = shellColour(s.tip)
    const add = (kind: number, dir: [number, number, number], lifeShare: number): void => {
      st.aShell.push(launchAt(i), kind, life, id)
      st.aApex.push(s.x, lift, s.r)
      st.aDir.push(...dir)
      st.aPhys.push(drag, grav, kind === ROCKET ? 0.32 : strand, lifeShare)
      st.aHue.push(...body)
      st.aTip.push(...tip)
    }
    add(ROCKET, [0, 0, 0], 1)
    // The shower: thickest at the head and thinning back down the trail, the
    // way embers come off a shell, each one leaning its own way out of it.
    for (let k = 0; k < SPARKS; k++)
      add(ROCKET, [rnd() * 2 - 1, Math.pow((k + rnd()) / SPARKS, 1.6), 2], 1)
    // The shell the drone is inside is seen from a few metres: it needs the
    // stars to still read as separate embers when it fills the frame.
    const n = Math.round(150 + 1100 * s.r) * (i === HERO ? 3 : 1)
    const turn = rnd() * 6.28
    for (let k = 0; k < n; k++) {
      // a Fibonacci sphere, seen from the side: even stars, denser at the rim
      const y = 1 - (2 * (k + 0.5)) / n
      const ring = Math.sqrt(1 - y * y)
      const phi = k * 2.39996 + turn
      const speed = 0.9 + 0.15 * rnd()
      const pistil = rnd() < (s.pistil ?? 0) ? 1 : 0
      add(
        s.kind,
        [Math.cos(phi) * ring * speed, y * speed, pistil],
        0.8 + 0.3 * rnd() - pistil * 0.2
      )
    }
    for (let k = 0; k < PUFF * Math.min(1, s.r / 0.12 + 0.2); k++) {
      sm.aShell.push(launchAt(i), s.r, life, id)
      sm.aApex.push(s.x, lift)
      // a cloud a little wider than the break, sagging below it
      sm.aOff.push(gauss() * 0.55, gauss() * 0.45 - 0.25, 1.4 + 2.2 * rnd())
      sm.aHue.push(...body)
    }
  })

  const strip: number[] = []
  const index: number[] = []
  for (let j = 0; j <= TRAIL; j++) {
    strip.push(j, -1, j, 1)
    if (j < TRAIL) index.push(2 * j, 2 * j + 1, 2 * j + 2, 2 * j + 1, 2 * j + 3, 2 * j + 2)
  }
  const stars = Object.entries(st).map(
    ([k, v]) =>
      [
        k,
        new InstancedBufferAttribute(new Float32Array(v), k === 'aShell' || k === 'aPhys' ? 4 : 3)
      ] as const
  )
  const count = st.aShell.length / 4

  const disposables: { dispose(): void }[] = []
  const scene = new Scene()
  const material = (
    vertexShader: string,
    fragmentShader: string,
    mirror: number
  ): ShaderMaterial => {
    const m = new ShaderMaterial({
      uniforms: { ...U, uMirror: { value: mirror } },
      vertexShader,
      fragmentShader,
      blending: AdditiveBlending,
      // the lake's copy is mirrored, which turns its triangles round
      side: DoubleSide,
      transparent: true,
      depthTest: false,
      depthWrite: false
    })
    disposables.push(m)
    return m
  }

  const strandGeo = new InstancedBufferGeometry()
  strandGeo.setAttribute('aStrip', new Float32BufferAttribute(strip, 2))
  strandGeo.setAttribute(
    'position',
    new Float32BufferAttribute(new Array((TRAIL + 1) * 6).fill(0), 3)
  )
  strandGeo.setIndex(index)
  const headGeo = new InstancedBufferGeometry()
  headGeo.setAttribute('position', new Float32BufferAttribute([0, 0, 0], 3))
  for (const g of [strandGeo, headGeo]) {
    for (const [k, a] of stars) g.setAttribute(k, a)
    g.instanceCount = count
    disposables.push(g)
  }

  const smokeGeo = new BufferGeometry()
  for (const [k, v] of Object.entries(sm)) {
    smokeGeo.setAttribute(
      k,
      new Float32BufferAttribute(v, k === 'aShell' ? 4 : k === 'aApex' ? 2 : 3)
    )
  }
  smokeGeo.setAttribute(
    'position',
    new BufferAttribute(new Float32Array((sm.aShell.length / 4) * 3), 3)
  )
  disposables.push(smokeGeo)

  // the lake: glints across it, the far shore's lights and their broken columns
  const lake: number[] = []
  const lakeHue: number[] = []
  for (let k = 0; k < 7000; k++) {
    lake.push(rnd(), Math.pow(rnd(), 1.3), 0, rnd())
    lakeHue.push(1, 1, 1)
  }
  const shore: Rgb[] = [hue('yellow'), hue('orange'), rgb(palette.hues.light)]
  for (let k = 0; k < 130; k++) {
    const x = rnd()
    const c = shore[k % 3].map((v) => v * (0.35 + 0.55 * rnd())) as Rgb
    const w = rnd()
    lake.push(x, -0.004 - 0.008 * rnd(), 1, w)
    lakeHue.push(...c)
    for (let d = 0; d < 6; d++) {
      lake.push(x, 0.01 + d * 0.012 + 0.004 * rnd(), 2, w + d * 0.13)
      lakeHue.push(...c)
    }
  }
  const lakeGeo = new BufferGeometry()
  lakeGeo.setAttribute('aLake', new Float32BufferAttribute(lake, 4))
  lakeGeo.setAttribute('aHue', new Float32BufferAttribute(lakeHue, 3))
  lakeGeo.setAttribute('position', new BufferAttribute(new Float32Array((lake.length / 4) * 3), 3))
  disposables.push(lakeGeo)

  const objects = [
    new Points(lakeGeo, material(LAKE_VERT, LAKE_FRAG, 0)),
    new Points(smokeGeo, material(SMOKE_VERT, SMOKE_FRAG, 0)),
    new Mesh(strandGeo, material(STRAND_VERT, STRAND_FRAG, 1)),
    new Points(headGeo, material(HEAD_VERT, HEAD_FRAG, 1)),
    new Mesh(strandGeo, material(STRAND_VERT, STRAND_FRAG, 0)),
    new Points(headGeo, material(HEAD_VERT, HEAD_FRAG, 0))
  ]
  objects.forEach((o, i) => {
    o.frustumCulled = false
    o.renderOrder = i
    scene.add(o)
  })
  const camera = new Camera()

  /** Which breaks are lighting the lake now, for the glints. */
  const bursts: { x: number; i: number; c: Rgb }[] = []
  function lightLake(t: number): void {
    bursts.length = 0
    SHOW.forEach((s, i) => {
      const since = t - launchAt(i)
      if (since < 0) return
      const tau = (since % CYCLE) - RISE
      if (tau < 0 || tau > PHYS[s.kind][3]) return
      const k = Math.min(1, tau * 8) * Math.exp(-tau * 0.7) * Math.min(1, s.r / 0.12 + 0.15)
      bursts.push({ x: s.x, i: k, c: shellColour(s.hue) })
    })
    bursts.sort((a, b) => b.i - a.i)
    for (let k = 0; k < 4; k++) {
      const b = bursts[k]
      U.uB.value[k].set(b ? b.x : 0, b ? b.i * 0.9 : 0, 0, 0)
      U.uBC.value[k].set(...(b ? b.c : ([0, 0, 0] as Rgb)))
    }
  }

  function draw(t: number, e: number): void {
    // the show is already under way when the slide opens: earlier shells are
    // still burning around the one the drone is riding
    U.uTime.value = t + PRE
    U.uPR.value = renderer.getPixelRatio()
    // The zoom runs down geometrically, which is what reads as the camera
    // moving back at a steady speed rather than slowing to a crawl.
    U.uCam.value.set(...droneCam(t, e, width, height))
    // Nothing is held down while the drone shot runs: no words are on screen.
    U.uCapK.value = e
    lightLake(t + PRE)
    // The host has already cleared to the night ground in display values; a
    // clear of our own would use the linear clear colour and paint near-black.
    renderer.autoClear = false
    renderer.render(scene, camera)
    renderer.autoClear = true
  }

  /** Where the pull-back had got to when the click came, and when that was. */
  let skipFrom: number | null = null
  let skipAt = 0
  let last = 0
  /** Intro progress at `t` ms: the planned move, or the rest of it in 350 ms. */
  const progress = (t: number): number => {
    if (skipFrom !== null) {
      return skipFrom + (1 - skipFrom) * smooth(clamp01((t - skipAt) / 350))
    }
    return plannedProgress(t)
  }
  return {
    introMs: INTRO * 1000,
    frame(t: number): void {
      last = t
      draw(t / 1000, progress(t))
    },
    still(): void {
      draw(STILL_AT, 1)
    },
    skipIntro(): void {
      if (skipFrom !== null) return
      skipFrom = progress(last)
      // A skip during the climb still lets the rocket reach its apex: the
      // pull-back has nowhere to leave from until the shell has broken, and
      // cutting away mid-climb is the jump this shot exists to remove.
      skipAt = Math.max(last, CLIMB * 1000)
    },
    resize(w: number, h: number): void {
      width = w
      height = h
      sizeUniforms()
    },
    dispose(): void {
      alive = false
      for (const d of disposables) d.dispose()
    }
  }
}
