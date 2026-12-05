/**
 * `month`: a storm front, advancing and never arriving.
 *
 * The caption carries the figures ("162 h, against 91.6 h in an average
 * month"), so the picture carries none. It is weather: a low horizon of small
 * cloud masses, and out of them a colossal front - shelf, tower, anvil - that
 * looms, engulfs, and is replaced by the next one already coming up behind it.
 * Nothing resolves.
 *
 * `lift` from the plan (peak hours over an average month, about 1.77 on the
 * real history) is the one thing the data decides: the tower's height and the
 * mass in it are scaled against the storm an average month would raise. The
 * horizon is scenery - not the eleven other months, not in calendar order, not
 * sized by anything - so there is no ranking to read off it.
 *
 * How it is drawn, all in one GL context, five draws:
 *
 * - **the sky** (one full-screen triangle): night, a faint cobalt lift toward
 *   the horizon, the distant masses as stipple dots and the ground below. Sky
 *   and ground are *ground*, so they are smooth shades; everything that is
 *   light is dots.
 * - **the mass** (one instanced draw): soft dots, three independently shaped
 *   masses at thirds of one cycle, so a front is always looming while another
 *   stands at the horizon. Massed, not sparse: the dots overlap many deep and
 *   read as one body with torn edges.
 * - **the rain** (one instanced draw): strands falling from each base, sheared
 *   downwind, densest under the core.
 * - **the lightning** (one instanced draw): a fractal channel, branching three
 *   generations, from high in the tower down through the base to the ground.
 *   It is the one bright thing here, and its spill is **not** a halo: the
 *   channel is a hard strand with a two-pixel edge, and the light it throws is
 *   carried by the mass's own dots brightening around it. No bloom, no glow
 *   patch.
 * - **the composite**: the art with the light right under each measured text
 *   line capped at what 4.5:1 allows, which during a flash is the hardest
 *   contrast case in the story. A cap, not a plate: a pixel already under it is
 *   untouched, so there is no rectangle behind the words.
 *
 * The advance is a wrap in log depth, the same trick a deep zoom needs: each
 * mass's depth falls exponentially with time and wraps, so the approach is at a
 * constant visual rate, goes on forever and never runs out of precision. A mass
 * that has come close is mostly outside the frame and dissolves - you cannot
 * see a cloud you are inside - which is also what keeps the fill rate bounded.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget
} from 'three'
import { monthPlan, stormScale } from '@shared/wrappedScenes/month'
import { TEXT_LINES, capFor, display, lineRects, placeRects } from '../contrast'
import { warmUp } from '../sceneKitA'
import type { SceneFactory } from '../scene'

/** The horizon first, the mass building above it, the text as the front takes the frame. */
const INTRO_MS = 2000
/** A skipped intro and the reduced-motion still land here, mid-flash. */
const SETTLED_MS = 3600
const SKIP_EASE_MS = 350
/** Past this the shader is linked whether `warmUp` has said so or not. */
const COMPILE_DEADLINE_MS = 700

/** Three masses at thirds of one cycle: one at the horizon, one looming, one overhead. */
const LAYERS = 3
/** How long one front takes to come from the horizon to over your head. */
const PERIOD_MS = 16000
/*
 * The depths the cycle runs between. Three masses a third of a cycle apart are
 * always in the ratio 1 : 0.56 : 0.32, so one is always at the horizon, one is
 * always the hero at 13-24 units, and one is always the near flank on its way
 * out of the top of the frame. The hero is never the one you are inside.
 */
const Z_FAR = 42
const Z_NEAR = 7.5
/** Time constant of the ease from rest, so the advance is at cruise as the text lands. */
const SPIN_UP_MS = 900

/** The mass, in world units with the eye on the ground and the horizon at y = 0. */
const HALF = 12
const DEPTH = 0.5
const BASE = 3.2
/** The tower an *average* month would raise; `lift` multiplies it. */
const TOP_UNIT = 7.0
/** Dots per mass at lift 1; `lift` multiplies this too, so the mass says what the height says. */
/*
 * Dots per mass at lift 1, and their size. Deliberately few and large: a cloud
 * reads as cumulus because it is lobed, and a lobe is one soft-edged disc. A
 * cloud of small Gaussian dots is an airbrush - it has no silhouette, which is
 * the one feature that says storm. Four or five of these deep is massed.
 */
const PUFFS_UNIT = 760
const PUFFS_MAX = 2000
const RAIN_PER = 1150
const BOLT_SEGS = 220

const FIRST_STRIKE_MS = 820
const GAP_MS = 1380
const STRIKE_LIFE_MS = 560

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x))
const smooth = (x: number): number => {
  const c = clamp01(x)
  return c * c * (3 - 2 * c)
}
const easeOut = (x: number): number => 1 - Math.pow(1 - clamp01(x), 3)
/** A linear luminance as the sRGB value that carries it: the cap is compared in that space. */
const encodeSrgb = (x: number): number =>
  x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055

/** Two palette colours mixed in the display values a render target holds. */
const blend = (a: string, b: string, t: number): Color => {
  const x = display(a)
  const y = display(b)
  return new Color(x.r + (y.r - x.r) * t, x.g + (y.g - x.g) * t, x.b + (y.b - x.b) * t)
}

const hash1 = (n: number): number => {
  const x = Math.sin(n * 127.1 + 0.37) * 43758.5453
  return x - Math.floor(x)
}
/** Smooth 1D noise, for the torn silhouette and the strike jitter. */
const noise1 = (x: number): number => {
  const i = Math.floor(x)
  const f = x - i
  return hash1(i) + (hash1(i + 1) - hash1(i)) * (f * f * (3 - 2 * f))
}

/**
 * The silhouette: a wide shelf, a tower narrowing above it, an anvil spreading
 * back out and flattening. Abstract - a shape, not a photograph of one.
 */
function profile(yn: number): number {
  if (yn < 0.18) return 0.86 + 0.72 * yn
  if (yn < 0.68) return 0.99 - 0.5 * smooth((yn - 0.18) / 0.5)
  return 0.49 + 0.95 * smooth((yn - 0.68) / 0.32)
}

const PROJECT = /* glsl */ `
uniform vec2 uRes;
uniform float uF, uCx, uHor;
// World (x right, y up from the horizon plane, z into the frame) to device pixels.
vec2 project(vec3 p) {
  float z = max(p.z, 0.25);
  return vec2(uCx + uF * p.x / z, uHor + uF * p.y / z);
}
vec4 clipOf(vec2 px) { return vec4(px / uRes * 2.0 - 1.0, 0.0, 1.0); }
`
/** Each layer's depth, fade, world x shift - picked without indexing an array. */
const LAYER_PICK = /* glsl */ `
uniform vec3 uZ, uA, uShift;
attribute float aL;
vec3 layerSel() {
  return vec3(step(aL, 0.5), step(0.5, aL) * step(aL, 1.5), step(1.5, aL));
}
`
const OFF_SCREEN = 'gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return;'

const CLIP_VERT = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }'

const SKY_FRAG = /* glsl */ `
precision highp float;
uniform vec2 uRes;
uniform float uS, uHor, uHorizonIn, uFlash, uFlashX;
uniform vec3 cNight, cCobalt, cHorizon, cFlash;
float h21(vec2 p) {
  uvec2 v = uvec2(ivec2(floor(p)) + 65536);
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  return float(v.x ^ v.y) / 4294967295.0;
}
float vn(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
/*
 * A dot per small cell whose area carries the brightness, so the far masses and
 * the light on the ground are dots rather than a patch. Below a quarter the
 * dots stop shrinking and thin out at random instead.
 */
float stip(vec2 p, float cell, float v, float seed) {
  p = mat2(0.866, 0.5, -0.5, 0.866) * p;
  vec2 id = floor(p / cell);
  float vv = clamp(v, 0.0, 1.0);
  if (h21(id + seed + 3.0) >= vv * 4.0) return 0.0;
  vec2 j = vec2(h21(id + seed), h21(id + seed + 19.0));
  vec2 ctr = (id + 0.1 + 0.8 * j) * cell;
  float r = cell * sqrt(max(vv, 0.25) / 3.1416);
  return smoothstep(r + 0.55, r - 0.55, length(p - ctr)) * (0.85 + 0.3 * j.y);
}
void main() {
  vec2 p = gl_FragCoord.xy;
  float cell = max(1.7, 2.0 * uS);
  vec3 c = cNight;
  if (p.y >= uHor) {
    // The sky is ground: night overhead, the faintest cobalt lift at the horizon.
    float hy = (p.y - uHor) / max(uRes.y - uHor, 1.0);
    c = mix(cNight, cCobalt, 0.35 * pow(1.0 - hy, 3.4));
    /*
     * The distant masses: scenery. Two octaves of noise give whatever number of
     * lumps composes well across the frame - never eleven, never in order, never
     * sized by anything. They are the ground the storm rises out of.
     */
    float x = p.x / (210.0 * uS);
    float top = uHor + uS * (7.0 + 46.0 * pow(vn(vec2(x, 3.3)), 1.7) + 15.0 * vn(vec2(x * 2.9, 8.1)));
    if (p.y < top) {
      /*
       * A smooth shade, not stipple. These are cloud, not light, and the dots
       * rule covers light only - drawn as halftone at this scale the whole band
       * read as confetti across the bottom of the frame.
       */
      float d = (top - p.y) / max(top - uHor, 1.0);
      /*
       * The band's light has to reach zero at its base as well as its top. It
       * ended on 0.3 of full at the horizon, and the horizon is a straight line
       * across every column - which drew the band's bottom as a ruled edge.
       */
      float band = smoothstep(0.0, 0.5, d) * smoothstep(1.0, 0.82, d);
      float v = 0.17 * band * (0.3 + 0.7 * (1.0 - d)) * uHorizonIn;
      float near = exp(-abs(p.x - uFlashX) / (0.5 * uRes.x));
      vec3 hc = mix(cHorizon, cFlash, 0.7 * uFlash * near);
      c += hc * (v + 0.28 * uFlash * near * band);
    }
  } else {
    // The ground: a dark shade, with a strike's light on it as dots, never a wash.
    float d = (uHor - p.y) / max(uHor, 1.0);
    /*
     * The same cobalt at the join as the sky's, or the two shades meet in a step
     * one pixel tall and 2,375 columns wide - which reads as the edge of a
     * rectangle laid over the picture, the one line a sky never has.
     */
    c = mix(cNight, cCobalt, 0.35 * pow(1.0 - d, 2.6));
    float near = exp(-abs(p.x - uFlashX) / (0.42 * uRes.x)) * exp(-d * 2.6);
    c += cFlash * stip(p, cell * 1.3, 0.18 * uFlash * near, 29.0);
  }
  c += (h21(p) - 0.5) / 255.0;
  gl_FragColor = vec4(c, 1.0);
}
`

const CLOUD_VERT = /* glsl */ `
${PROJECT}
${LAYER_PICK}
uniform float uT, uIn, uBase, uTop, uFlash, uFlashK;
uniform vec3 uBolt, cCloud, cFlash;
attribute vec4 aPos; // x, y, z within the mass; dot radius
attribute vec4 aJit; // brightness, boil phase, boil rate, rim
varying vec2 vUv;
varying vec3 vCol;
varying float vSeed;
void main() {
  vec3 sel = layerSel();
  float Z0 = dot(uZ, sel);
  float fade = dot(uA, sel);
  vSeed = aJit.y;
  // The mass boils as it comes: every dot on its own slow clock.
  float boil = sin(uT * aJit.z + aJit.y);
  vec3 w = vec3(
    aPos.x + dot(uShift, sel) + 0.42 * boil,
    aPos.y + 0.26 * sin(uT * aJit.z * 0.71 + aJit.y * 1.7),
    aPos.z + Z0
  );
  if (w.z < 0.8 || fade <= 0.001) { ${OFF_SCREEN} }
  vec2 s = project(w);
  float rad = uF * aPos.w * (1.0 + 0.17 * boil) / w.z;
  if (s.x + rad < -4.0 || s.x - rad > uRes.x + 4.0 || s.y + rad < -4.0 || s.y - rad > uRes.y + 4.0) {
    ${OFF_SCREEN}
  }
  // Too close to see: you are inside it. This is also what bounds the fill rate.
  float near = 1.0 - smoothstep(0.1 * uRes.y, 0.26 * uRes.y, rad);
  float haze = smoothstep(1.0, 0.45, w.z / ${Z_FAR}.0);
  // Lit from above, and from the far side: the upwind flank - which is the side
  // the slide's text is on - is the mass's dark one.
  // Nearly even across the body, so what reads is the silhouette and not a
  // gradient: a storm is known by its base and its anvil, and both are edges.
  float lit = (0.74 + 0.26 * smoothstep(uBase, uTop, aPos.y))
    * (0.72 + 0.28 * smoothstep(-0.95, 0.5, aPos.x / ${HALF}.0));
  float flash = uFlash * exp(-length(w - uBolt) / uFlashK);
  vCol = (cCloud * lit * (0.86 + 0.28 * boil) + cFlash * flash)
    * aJit.x * aJit.w * fade * near * haze * uIn;
  if (dot(vCol, vec3(1.0)) < 0.0015) { ${OFF_SCREEN} }
  vUv = position.xy;
  gl_Position = clipOf(s + position.xy * rad);
}
`
const CLOUD_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec3 vCol;
varying float vSeed;
void main() {
  // Lobed, not round: a circle this size reads as bokeh, which is the one thing
  // a cloud must not look like. Three and five lobes on the dot's own seed.
  float a = atan(vUv.y, vUv.x);
  float wob = 1.0 + 0.2 * sin(3.0 * a + vSeed) + 0.13 * sin(5.0 * a - vSeed * 1.7);
  float d = length(vUv) / wob;
  if (d > 1.0) discard;
  gl_FragColor = vec4(vCol * smoothstep(1.0, 0.42, d) * (0.72 + 0.28 * (1.0 - d * d)), 1.0);
}
`

/** Rain and lightning are both strands: a quad between two projected world points. */
const STRAND = /* glsl */ `
vec4 strand(vec3 a3, vec3 b3, vec2 corner, float halfPx, out float ok) {
  vec2 a = project(a3);
  vec2 b = project(b3);
  vec2 t = b - a;
  float len = max(length(t), 1e-3);
  vec2 n = vec2(-t.y, t.x) / len;
  /*
   * Square caps: the bolt's segments butt end to end, and plain rectangles leave a
   * wedge of nothing on the outside of every bend, which reads as a dashed line.
   * Half a width at each end is enough to overlap. A lone rain strand grows by the
   * same 2px, which is nothing against its length.
   */
  vec2 ext = (t / len) * halfPx;
  a -= ext;
  b += ext;
  vec2 lo = min(a, b) - halfPx;
  vec2 hi = max(a, b) + halfPx;
  ok = (hi.x < -4.0 || lo.x > uRes.x + 4.0 || hi.y < -4.0 || lo.y > uRes.y + 4.0) ? 0.0 : 1.0;
  vec2 at = mix(a, b, corner.y * 0.5 + 0.5) + n * corner.x * halfPx;
  return clipOf(at);
}
`

const RAIN_VERT = /* glsl */ `
${PROJECT}
${LAYER_PICK}
${STRAND}
uniform float uT, uIn, uBase, uShear, uFlash, uFlashK;
uniform vec3 uBolt, cRain, cFlash;
attribute vec4 rA; // x, z, phase, length
attribute vec4 rB; // width seed, fall speed, brightness, spare
varying vec2 vUv;
varying vec3 vCol;
void main() {
  vec3 sel = layerSel();
  float Z0 = dot(uZ, sel);
  float fade = dot(uA, sel);
  /*
   * Each strand leaves the base at its own height and falls its own distance to
   * the ground, so no two tops line up: a shared top plane drew one straight
   * horizontal edge, which is the line weather never makes.
   */
  float top = uBase + 1.5 * rB.w;
  float fall = top + 0.4;
  float y = top - mod(rA.z * fall + uT * rB.y, fall);
  float x = rA.x + dot(uShift, sel) + uShear * (uBase - y);
  float z = rA.y + Z0;
  if (z < 0.8 || fade <= 0.001) { ${OFF_SCREEN} }
  vec3 a3 = vec3(x, y, z);
  float drop = min(rA.w, y + 0.12);
  vec3 b3 = vec3(x + uShear * drop, y - drop, z);
  float hwT = uF * (0.022 + 0.034 * rB.x) / z;
  /*
   * A strand under about 2px wide is invisible however bright its colour: the only
   * pixel centres it covers sit at the quad's own edge, where 1 - abs(vUv.x) has
   * already faded it out. So it is never narrower than 1.2px and the coverage it
   * did not earn comes off its brightness instead.
   */
  float hw = max(hwT, 1.9);
  float cover = clamp(hwT / hw, 0.6, 1.0);
  float near = 1.0 - 0.75 * smoothstep(0.14 * uRes.y, 0.4 * uRes.y, uF * drop / z);
  float haze = smoothstep(1.0, 0.45, z / ${Z_FAR}.0);
  float flash = uFlash * exp(-length(a3 - uBolt) / (uFlashK * 0.8));
  vCol = (cRain * (0.5 + 0.5 * rB.z) + cFlash * flash * 1.3)
    * rB.z * fade * near * haze * cover * uIn * smoothstep(-0.12, 0.25, y);
  float ok;
  vec4 at = strand(a3, b3, position.xy, hw, ok);
  if (ok < 0.5 || dot(vCol, vec3(1.0)) < 0.0015) { ${OFF_SCREEN} }
  vUv = position.xy;
  gl_Position = at;
}
`
const RAIN_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec3 vCol;
void main() {
  float e = smoothstep(1.0, 0.25, abs(vUv.x)) * smoothstep(1.0, 0.5, abs(vUv.y));
  gl_FragColor = vec4(vCol * e, 1.0);
}
`

const BOLT_VERT = /* glsl */ `
${PROJECT}
${STRAND}
uniform float uBoltAge, uBoltLight, uBoltZ, uBoltX, uBase, uIn;
uniform vec3 cBolt, cCore;
attribute vec4 bA; // x0, y0, x1, y1 within the mass
attribute vec4 bB; // z, width, start time (ms), generation
varying vec2 vUv;
varying vec3 vCol;
void main() {
  // The leader runs down the channel: a segment is dark until its own moment.
  float on = smoothstep(0.0, 26.0, uBoltAge - bB.z) * uBoltLight;
  if (on <= 0.002) { ${OFF_SCREEN} }
  float z = bB.x + uBoltZ;
  vec3 a3 = vec3(bA.x + uBoltX, bA.y, z);
  vec3 b3 = vec3(bA.z + uBoltX, bA.w, z);
  /*
   * Inside the cloud the channel is veiled and only the mass's dots show the
   * light; below the base it is the bright thing on the slide. This is why it is
   * drawn as a strand and never as a halo.
   */
  float out_ = smoothstep(uBase * 2.6, uBase * 0.6, 0.5 * (bA.y + bA.w));
  float vis = mix(0.55, 1.0, out_);
  // Never under 2px: see the note on the rain's width. A channel 3px wide drawn
  // with a soft edge is a channel nobody sees.
  float hwT = uF * bB.y * 0.05 / max(z, 0.3);
  float hw = clamp(hwT, 2.0, 13.0);
  /*
   * A channel at one flat value reads as a drawn vector rather than as light, so
   * the brightness undulates down the run. It rides on the segment's own start
   * time, which climbs monotonically from the top, so neighbours stay close: a
   * per-segment random beaded the chain, and fading a segment's ends - the other
   * obvious place to put variation - dashes it.
   */
  float flick = 0.72 + 0.28 * (0.5 + 0.5 * sin(bB.z * 0.17));
  /*
   * Yellow-hot, not white-flat. The slide's headline is yellow because
   * lightning is, so the channel has to keep the hue: it leans on the near-white
   * core only low in its run, and the gain stays near 1 so the blue channel is
   * never driven to clipping with the other two. At 2.6x every segment below the
   * cloud base saturated all three, which is the flat patch the dots rule bans.
   */
  vCol = mix(cBolt, cCore, 0.05 + 0.2 * out_)
    * on * vis * uIn * flick * (1.15 - 0.2 * bB.w) * clamp(hwT / hw, 0.55, 1.0);
  float ok;
  vec4 at = strand(a3, b3, position.xy, hw, ok);
  if (ok < 0.5) { ${OFF_SCREEN} }
  vUv = position.xy;
  gl_Position = at;
}
`
const BOLT_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec3 vCol;
void main() {
  // A hard core with a two-pixel edge. No gradient round it: a halo is forbidden here.
  // No taper along the length: segments butt end to end, and fading their ends dashes the channel.
  float e = smoothstep(1.0, 0.5, abs(vUv.x));
  gl_FragColor = vec4(vCol * e, 1.0);
}
`

/*
 * The composite: the art, with the light right under each line of text capped
 * at what 4.5:1 allows. A cap, not a mask - a pixel already below it is left
 * exactly as it was, so the dark between the dots is untouched and nothing has
 * an edge. The scaling happens on the pixel's luminance *in sRGB*, which is the
 * space the caps are in: scaling by cap / eL lands a grey pixel on exactly the
 * capped luminance. (The `pow(cap / L, 1 / 2.4)` form drops sRGB's 0.055 offset
 * and leaves a fully capped pixel 40% brighter than the cap.)
 */
const COMP_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uTex;
uniform vec2 uRes;
uniform vec4 uRects[3];
uniform float uCaps[3];
uniform float uPR;
void main() {
  vec2 px = gl_FragCoord.xy;
  vec3 c = texture2D(uTex, px / uRes).rgb;
  vec3 l = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
  float L = dot(l, vec3(0.2126, 0.7152, 0.0722));
  float eL = max(L <= 0.0031308 ? 12.92 * L : 1.055 * pow(L, 1.0 / 2.4) - 0.055, 1e-4);
  float k = 1.0;
  for (int i = 0; i < 3; i++) {
    vec4 r = uRects[i];
    vec2 q = max(max(r.xy - px, px - r.zw), 0.0);
    float w = 1.0 - smoothstep(4.0 * uPR, 22.0 * uPR, length(q));
    k = min(k, mix(1.0, min(1.0, uCaps[i] / eL), w));
  }
  gl_FragColor = vec4(c * k, 1.0);
}
`

/** One full-screen triangle. */
function fullScreen(): BufferGeometry {
  const g = new BufferGeometry()
  g.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)
  )
  return g
}

/** A unit quad for an instanced sprite or strand: x picks the side, y the end. */
function quadGeometry(count: number): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry()
  g.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)
  )
  g.setIndex([0, 1, 2, 0, 2, 3])
  g.instanceCount = count
  return g
}

const month: SceneFactory = (ctx) => {
  const { renderer, palette } = ctx
  const P = palette.hues
  let width = Math.max(1, ctx.width)
  let height = Math.max(1, ctx.height)
  const pr = (): number => renderer.getPixelRatio()

  // The only figure the picture uses, and the only one it may. `stormScale` is
  // shared so the lift-of-0 and lift-of-1 guards can be pinned without a context.
  const plan = monthPlan(ctx.slide.chart?.kind === 'bars' ? ctx.slide.chart.bars : undefined)
  const L = stormScale(plan.lift)
  const TOP = BASE + TOP_UNIT * L
  const PUFFS = Math.min(PUFFS_MAX, Math.round(PUFFS_UNIT * L))
  /** Downwind lean of the rain, and of the anvil's overhang toward the viewer. */
  const SHEAR = 0.34

  let seed = 1301
  const rnd = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }

  // ---- the three masses: shaped independently, so the procession is not one
  // shape at three scales (which would read as a zoom, not as weather).
  const aPos = new Float32Array(LAYERS * PUFFS * 4)
  const aJit = new Float32Array(LAYERS * PUFFS * 4)
  const aCloudL = new Float32Array(LAYERS * PUFFS)
  const rA = new Float32Array(LAYERS * RAIN_PER * 4)
  const rB = new Float32Array(LAYERS * RAIN_PER * 4)
  const aRainL = new Float32Array(LAYERS * RAIN_PER)
  for (let l = 0; l < LAYERS; l++) {
    const tear = 37 * (l + 1)
    for (let i = 0; i < PUFFS; i++) {
      const k = l * PUFFS + i
      // A fifth of the mass is held for the anvil, which would otherwise be a wisp.
      const yn = i % 5 === 0 ? 0.72 + 0.28 * rnd() : Math.pow(rnd(), 1.3) * 0.86
      const th = rnd() * 6.2832
      // A torn silhouette rather than an ellipse: the rim wanders with height and angle.
      const edge = profile(yn) * (0.84 + 0.3 * noise1(tear + th * 2.1 + yn * 4.6))
      const rad = Math.pow(rnd(), 0.62)
      const y = BASE + yn * (TOP - BASE)
      aPos.set(
        [
          edge * HALF * rad * Math.cos(th) + 2.4 * yn * yn,
          y,
          edge * HALF * DEPTH * rad * Math.sin(th) - 5.2 * yn * yn,
          (0.26 + 0.6 * Math.pow(rnd(), 1.1)) * (0.75 + 0.5 * yn)
        ],
        k * 4
      )
      aJit.set(
        [0.62 + 0.38 * rnd(), rnd() * 6.2832, 0.3 + 0.8 * rnd(), 1 - 0.25 * Math.pow(rad, 3)],
        k * 4
      )
      aCloudL[k] = l
    }
    for (let i = 0; i < RAIN_PER; i++) {
      const k = l * RAIN_PER + i
      // Gently toward the middle: thickest under the core, but flat enough that the
      // additive pile never clips to white.
      const x = (rnd() + rnd() - 1) * HALF * 0.95
      rA.set([x, (rnd() * 2 - 1) * HALF * DEPTH * 0.8, rnd(), 0.35 + 2.4 * rnd()], k * 4)
      rB.set([rnd(), 2.4 + 1.6 * rnd(), 0.18 + 0.82 * Math.pow(rnd(), 1.3), rnd()], k * 4)
      aRainL[k] = l
    }
  }

  // ---- the lightning: a fractal channel, rebuilt per strike (about once a second).
  const bA = new Float32Array(BOLT_SEGS * 4)
  const bB = new Float32Array(BOLT_SEGS * 4)
  const boltOrigin = new Vector3()
  let boltX = 0
  let boltZ = 0
  let boltLayer = 0
  let builtStrike = -1

  function buildBolt(k: number): void {
    seed = (k * 2654435761 + 7) >>> 0
    bA.fill(0)
    bB.fill(0)
    let n = 0
    // Mostly right of centre, where the slide's text is not.
    const x0 = HALF * (0.12 + 0.46 * rnd()) * (rnd() < 0.78 ? 1 : -1)
    const z0 = (rnd() * 2 - 1) * HALF * DEPTH * 0.5
    interface Branch {
      x: number
      y: number
      vx: number
      span: number
      gen: number
      t0: number
    }
    const stack: Branch[] = [{ x: 0, y: 0.62 * TOP, vx: 0, span: 0.62 * TOP, gen: 0, t0: 0 }]
    while (stack.length > 0 && n < BOLT_SEGS - 8) {
      const b = stack.pop() as Branch
      const steps = b.gen === 0 ? 17 : Math.max(2, 7 - 2 * b.gen)
      const dy = b.span / steps
      // High in the tower a branch spreads sideways; low down it reaches for the ground.
      const spread = b.gen === 0 ? 0.26 : 0.55 + 0.5 * b.gen
      let x = b.x
      let y = b.y
      let vx = b.vx
      for (let s = 0; s < steps && n < BOLT_SEGS - 1; s++) {
        vx = vx * 0.62 + (rnd() * 2 - 1) * spread
        const nx = x + vx * dy
        const ny = y - dy
        const t = b.t0 + (s / steps) * (b.gen === 0 ? 82 : 46)
        bA.set([x, y, nx, ny], n * 4)
        // One depth for the whole channel. Jittering z per segment moved each
        // endpoint by uF*y/z, so segments that share a world point landed ~8px
        // apart on screen - which is what dashed the lower half of the bolt.
        bB.set([z0, Math.max(0.3, 1 - 0.28 * b.gen), t, b.gen], n * 4)
        n++
        x = nx
        y = ny
        if (b.gen < 3 && rnd() < (b.gen === 0 ? 0.42 : 0.3) && s > 0) {
          stack.push({
            x,
            y,
            vx: vx + (rnd() * 2 - 1) * (1.2 + b.gen),
            span: (b.span - s * dy) * (0.3 + 0.32 * rnd()),
            gen: b.gen + 1,
            t0: t
          })
        }
      }
    }
    boltGeo.attributes.bA.needsUpdate = true
    boltGeo.attributes.bB.needsUpdate = true
    boltX = x0
    // The light the mass sees comes from the middle of the channel, where it is.
    boltOrigin.set(x0, 0.32 * TOP, z0)
  }

  // ---- uniforms, shared where the shaders agree
  const shared = {
    uRes: { value: new Vector2(1, 1) },
    uF: { value: 1 },
    uCx: { value: 0 },
    uHor: { value: 0 },
    uS: { value: 1 },
    uT: { value: 0 },
    uIn: { value: 0 },
    uHorizonIn: { value: 0 },
    uZ: { value: new Vector3() },
    uA: { value: new Vector3() },
    uShift: { value: new Vector3(0, 3.5, -2.5) },
    uBase: { value: BASE },
    uTop: { value: TOP },
    uShear: { value: SHEAR },
    uFlash: { value: 0 },
    uFlashK: { value: 5.5 },
    uFlashX: { value: 0 },
    uBolt: { value: new Vector3() },
    uBoltAge: { value: 0 },
    uBoltLight: { value: 0 },
    uBoltX: { value: 0 },
    uBoltZ: { value: 20 },
    cNight: { value: display(P.night) },
    cCobalt: { value: display(P.cobalt) },
    cHorizon: { value: blend(P.cobalt, P.light, 0.22) },
    // The resting mass: cobalt pulled well toward the light, so it is slate and not neon.
    cCloud: { value: blend(P.cobalt, P.light, 0.52).multiplyScalar(0.125) },
    cRain: { value: blend(P.cyan, P.light, 0.5).multiplyScalar(0.3) },
    cFlash: { value: blend(P.yellow, P.light, 0.42).multiplyScalar(0.09) },
    cBolt: { value: blend(P.yellow, P.light, 0.05) },
    cCore: { value: display(P.light) }
  }

  const mat = (vertexShader: string, fragmentShader: string, additive: boolean): ShaderMaterial =>
    new ShaderMaterial({
      uniforms: shared,
      vertexShader,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
      // Every mesh here is a flat screen-space billboard, so facing is meaningless -
      // and strand() winds its quad clockwise in NDC, which FrontSide culls outright.
      side: DoubleSide,
      ...(additive ? { transparent: true, blending: AdditiveBlending } : {})
    })

  const skyGeo = fullScreen()
  const skyMat = mat(CLIP_VERT, SKY_FRAG, false)
  const sky = new Mesh(skyGeo, skyMat)
  sky.frustumCulled = false
  sky.renderOrder = 0

  const cloudGeo = quadGeometry(LAYERS * PUFFS)
  cloudGeo.setAttribute('aPos', new InstancedBufferAttribute(aPos, 4))
  cloudGeo.setAttribute('aJit', new InstancedBufferAttribute(aJit, 4))
  cloudGeo.setAttribute('aL', new InstancedBufferAttribute(aCloudL, 1))
  const cloudMat = mat(CLOUD_VERT, CLOUD_FRAG, true)
  const cloud = new Mesh(cloudGeo, cloudMat)
  cloud.frustumCulled = false
  cloud.renderOrder = 1

  const rainGeo = quadGeometry(LAYERS * RAIN_PER)
  rainGeo.setAttribute('rA', new InstancedBufferAttribute(rA, 4))
  rainGeo.setAttribute('rB', new InstancedBufferAttribute(rB, 4))
  rainGeo.setAttribute('aL', new InstancedBufferAttribute(aRainL, 1))
  const rainMat = mat(RAIN_VERT, RAIN_FRAG, true)
  const rain = new Mesh(rainGeo, rainMat)
  rain.frustumCulled = false
  rain.renderOrder = 2

  const boltGeo = quadGeometry(BOLT_SEGS)
  boltGeo.setAttribute('bA', new InstancedBufferAttribute(bA, 4))
  boltGeo.setAttribute('bB', new InstancedBufferAttribute(bB, 4))
  const boltMat = mat(BOLT_VERT, BOLT_FRAG, true)
  const bolt = new Mesh(boltGeo, boltMat)
  bolt.frustumCulled = false
  bolt.renderOrder = 3

  const scene = new Scene()
  scene.add(sky, cloud, rain, bolt)
  const camera = new OrthographicCamera()

  // ---- the composite, where the flash is held to 4.5:1 under the words
  const rt = new WebGLRenderTarget(1, 1, { depthBuffer: false })
  const rects = TEXT_LINES.map(() => new Vector4(-1e4, -1e4, -1e4, -1e4))
  const compGeo = fullScreen()
  const compMat = new ShaderMaterial({
    uniforms: {
      uTex: { value: rt.texture },
      uRes: { value: new Vector2(1, 1) },
      uRects: { value: rects },
      uCaps: {
        /*
         * `capFor`'s own cap, with nothing taken off it: the measured headline
         * sits at 11-12.5:1 against a 4.5 floor, so a second margin was only
         * darkening the art under the words to buy headroom nothing spends.
         */
        value: [
          capFor(palette.headline, 1),
          capFor(palette.text, 1),
          capFor(palette.text, 0.75)
        ].map(encodeSrgb)
      },
      uPR: { value: 1 }
    },
    vertexShader: CLIP_VERT,
    fragmentShader: COMP_FRAG,
    depthTest: false,
    depthWrite: false
  })
  const comp = new Mesh(compGeo, compMat)
  comp.frustumCulled = false
  const compScene = new Scene()
  compScene.add(comp)

  const layout = (): void => {
    const ratio = pr()
    const w = Math.round(width * ratio)
    const h = Math.round(height * ratio)
    rt.setSize(w, h)
    shared.uRes.value.set(w, h)
    shared.uS.value = h / 900
    // A low horizon, so the storm towers over it; the core right of the text.
    shared.uHor.value = 0.2 * h
    shared.uF.value = 0.78 * h
    shared.uCx.value = 0.68 * w
    compMat.uniforms.uRes.value.set(w, h)
    compMat.uniforms.uPR.value = ratio
  }
  layout()

  let ready = false
  const done = (): void => {
    ready = true
  }
  warmUp(renderer, [
    [scene, camera],
    [compScene, camera]
  ]).then(done, done)

  /** When strike `k` fires, jittered so the rhythm is weather and not a metronome. */
  const strikeAt = (k: number): number =>
    FIRST_STRIKE_MS + k * GAP_MS + (noise1(k * 3.7) - 0.5) * 540
  /** The strike alight at `ms`, if any: the nearest three candidates, so it is exact. */
  function activeStrike(ms: number): { k: number; age: number } | null {
    const around = Math.floor((ms - FIRST_STRIKE_MS) / GAP_MS)
    for (let k = around + 1; k >= around - 1; k--) {
      if (k < 0) continue
      const age = ms - strikeAt(k)
      if (age >= 0 && age <= STRIKE_LIFE_MS) return { k, age }
    }
    return null
  }
  /**
   * The return stroke and its re-strikes: a leader, a spike, a decay, two
   * flickers. Half the strikes are the far, weaker kind.
   */
  function strikeLight(k: number, age: number): number {
    const strength = hash1(k * 11.3 + 2.1) < 0.52 ? 1 : 0.42
    let v = 0.22 * smooth(age / 55)
    v += 1.0 * smooth((age - 55) / 45) * Math.exp(-Math.max(0, age - 100) / 105)
    v += 0.5 * Math.exp(-Math.abs(age - 215) / 38)
    v += 0.32 * Math.exp(-Math.abs(age - 330) / 46)
    return Math.min(1.35, v) * strength * smooth((STRIKE_LIFE_MS - age) / 90)
  }

  const draw = (ms: number): void => {
    if (!ready && ms < COMPILE_DEADLINE_MS) return
    ready = true
    placeRects(renderer, width, height, lineRects(), rects)

    /*
     * The advance: each mass's depth falls exponentially and wraps, so the rate
     * reads constant, the procession never ends and float32 never runs out. The
     * ease is on the clock, so the front starts from rest and is at cruise as
     * the text lands.
     */
    const adv = ms - SPIN_UP_MS * (1 - Math.exp(-Math.max(0, ms) / SPIN_UP_MS))
    const ratio = Z_NEAR / Z_FAR
    for (let l = 0; l < LAYERS; l++) {
      const u = (((adv / PERIOD_MS + l / LAYERS) % 1) + 1) % 1
      const z = Z_FAR * Math.pow(ratio, u)
      shared.uZ.value.setComponent(l, z)
      /*
       * A mass is only at full strength while its whole silhouette is in the
       * frame - roughly 26 to 14 units out. Nearer than that it is already
       * wider than the window, so it leaves rather than engulfing: what reads
       * as inevitable is the next one behind it, not being swallowed by this one.
       */
      shared.uA.value.setComponent(l, smooth((u - 0.05) / 0.17) * (1 - smooth((u - 0.5) / 0.15)))
    }
    shared.uT.value = ms / 1000
    shared.uIn.value = smooth((ms - 320) / 1500)
    shared.uHorizonIn.value = smooth(ms / 620)

    const strike = activeStrike(ms)
    if (strike === null) {
      shared.uFlash.value = 0
      shared.uBoltLight.value = 0
    } else {
      if (strike.k !== builtStrike) {
        builtStrike = strike.k
        buildBolt(strike.k)
        /*
         * The mass that is dominating the frame takes the strike - the one with
         * the most presence, never the one nearest some depth. Picking by depth
         * chose a mass that had already faded out, and its own fade then
         * multiplied the whole flash by zero: lightning that lit nothing.
         */
        boltLayer = 0
        for (let l = 1; l < LAYERS; l++) {
          if (shared.uA.value.getComponent(l) > shared.uA.value.getComponent(boltLayer))
            boltLayer = l
        }
      }
      boltZ = shared.uZ.value.getComponent(boltLayer)
      const shift = shared.uShift.value.getComponent(boltLayer)
      const light =
        strikeLight(strike.k, strike.age) * (0.5 + 0.5 * shared.uA.value.getComponent(boltLayer))
      shared.uFlash.value = light
      shared.uBoltLight.value = light
      shared.uBoltAge.value = strike.age
      shared.uBoltX.value = boltX + shift
      /*
       * Nearer than the mass it hangs in, so the channel reads at a glance -
       * and deliberately not matched by `uBolt`, the origin the cloud and rain
       * sample their flash from. Pulling the light forward too would put it
       * 0.28 of a mass depth from the dots it is meant to light, which at
       * `uFlashK` 5.5 is 0.68x on the nearest mass and 0.11x on the farthest:
       * lightning that lights nothing, the fault the mass-picking note records.
       * Pushing the channel back to match costs it 28% of its drawn size and
       * drops its thinner segments onto the 2px floor. So the glow's centre
       * sits a little behind the channel; that is the cheaper of the three.
       */
      shared.uBoltZ.value = boltZ * 0.72
      shared.uBolt.value.set(boltOrigin.x + shift, boltOrigin.y, boltOrigin.z + boltZ)
      shared.uFlashX.value =
        shared.uCx.value + (shared.uF.value * (boltX + shift)) / Math.max(boltZ, 1)
    }

    const prev = renderer.getRenderTarget()
    renderer.setRenderTarget(rt)
    renderer.render(scene, camera)
    renderer.setRenderTarget(prev)
    renderer.render(compScene, camera)
  }

  let skipFrom: number | null = null
  let skipNeed = 0
  let lastT = 0

  return {
    introMs: INTRO_MS,
    frame: (t) => {
      lastT = t
      // A skip eases the remainder of the intro in rather than cutting to it.
      const offset = skipFrom === null ? 0 : skipNeed * easeOut((t - skipFrom) / SKIP_EASE_MS)
      draw(t + offset)
    },
    still: () => draw(SETTLED_MS),
    skipIntro: () => {
      if (skipFrom !== null) return
      skipFrom = lastT
      skipNeed = Math.max(0, SETTLED_MS - lastT)
    },
    resize: (w, h) => {
      width = Math.max(1, w)
      height = Math.max(1, h)
      layout()
    },
    dispose: () => {
      for (const d of [skyGeo, cloudGeo, rainGeo, boltGeo, compGeo]) d.dispose()
      for (const m of [skyMat, cloudMat, rainMat, boltMat, compMat]) m.dispose()
      rt.dispose()
    }
  }
}

export default month
