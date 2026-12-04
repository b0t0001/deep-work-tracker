/**
 * `course`: a 山水 (shan shui) landscape brushed onto paper (frame 11).
 *
 * Peaks dissolve into mist at the left and the right, a far range is washed in
 * the 青绿 (qinglu) blue-green of Wang Ximeng's scroll, and the middle is an
 * open lake. An ink shore with two umbrella pines stands at the lower left, an
 * ink headland at the right, birds fly toward a pink sun, and a pink seal marks
 * the corner. No data: the headline names the course.
 *
 * Nothing is a flat fill. Every range is pigment laid in hemp-fiber strands
 * that run parallel to its ridge and thin into brush grain at its foot;
 * the mist is thousands of paper-white wisps drifting across those feet, so the
 * peaks literally dissolve into particles; the pines are dry-brush ribbons with
 * foliage dabbed on as overlapping ink blots; the lake is broken dry strokes.
 * Pigment is laid Beer-Lambert in linear light, so washes darken where they
 * overlap the way watercolour does.
 *
 * Motion: it is painted in the order a brush lays a landscape down, two things
 * in hand at most - the sun and the farthest haze, then the two distant ranges,
 * then the two middle ranges, the great peak, the near headland, the lake, the
 * shore, the pines root to tip, the birds, and the seal pressed last, which is
 * where a seal goes. The ranges are down by `introMs` and the text comes up on
 * them; the shore, pines, birds and seal go on painting underneath it. Then the
 * mist drifts at about 1% of the frame a second, the lake swells, and a flock
 * crosses toward the sun every 26 seconds, shrinking into the distance.
 *
 * Contrast: the ink thins only in a tight soft margin round the slide's own
 * words and the chrome; no plate. Arrives by the ink transition. Four draw
 * calls, and no per-frame CPU work beyond three uniforms.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Mesh,
  OrthographicCamera,
  Points,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4
} from 'three'
import { rng } from '../sceneKitA'
import type { SceneFactory } from '../scene'

export const transitionIn = 'ink'

/** The text waits this long: long enough for the ranges and the lake. */
const INTRO_MS = 3000
/** The paint clock when the last range and the lake are down. The clock runs so this lands on INTRO_MS. */
const RANGES_DONE = 4.0
/** The paint clock's end. The shore, pines, birds and seal are painted under the text, after the intro. */
const PAINTED = 7.0
const PAINT_RATE = RANGES_DONE / (INTRO_MS / 1000)
/** A skipped intro eases the rest of the paint in over this long, rather than cutting to it. */
const SKIP_S = 0.35
/** The drift clock for the still: the flock part way to the sun. */
const STILL_T = 3.1
const MIST = 14000
const BIRDS = 18

/** A palette hex as display (sRGB) values 0..1, which the shaders expect. */
function rgb(hex: string): Vector3 {
  const n = parseInt(hex.slice(1), 16)
  return new Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

const NOISE = /* glsl */ `
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0; float a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; }
  return v / 0.9375;
}
`

// ---------------------------------------------------------------- the paper

const PAPER_VS = /* glsl */ `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`

/*
 * Positions are in frame units: y up from 0 to 1, x from 0 to the aspect.
 * Left things are placed from the left edge, right things from the right edge,
 * and the sky between by fraction of the width, so a narrower window keeps
 * the composition rather than cropping it. Figures are the frame's pixels / 900.
 */
const PAPER_FS = /* glsl */ `
precision highp float;
uniform vec2 uRes;
uniform float uDpr;
uniform float uT;
uniform float uP;
uniform vec4 uBox;
uniform float uLift;
uniform vec3 uPaper, uInk, uCyan, uCobalt, uPink;
${NOISE}
vec3 toLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toS(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float rev(float a, float b) { return clamp((uP - a) / (b - a), 0.0, 1.0); }

vec3 paperL;
vec3 col;
float guard;
float px;
vec2 p;
// Lay pigment of colour pig (sRGB) at density D: D = 1 is exactly the pigment on the paper.
void lay(vec3 pig, float D) {
  vec3 k = max(log(paperL / max(toLin(pig), vec3(1e-4))), vec3(0.0));
  col *= exp(-k * D * (1.0 - 0.82 * guard));
}

float sdBox(vec2 q, vec4 r) {
  vec2 d = max(r.xy - q, q - r.zw);
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

/*
 * One summit of a range: its top in y, or far below when x is off its flanks.
 * The two flanks are deliberately unequal - a mountain has a steep face and a
 * long shoulder, and a row of isoceles triangles is the thing that gives a
 * drawn range away. Which side is steep comes from the summit's own seed.
 */
float summit(float x, vec3 pk, float base, float seed) {
  float sk = 0.45 + 1.1 * noise(vec2(seed * 7.3, 1.7));
  float w = pk.z * (x < pk.x ? sk : 2.0 - sk);
  float u = abs(x - pk.x) / w;
  if (u >= 1.0) return -9.0;
  float k = pow(1.0 - u, x < pk.x ? 1.35 + 0.7 * sk : 2.05 - 0.7 * sk) * (0.9 + 0.2 * noise(vec2(x * 34.6, seed)));
  return base + (pk.y - base) * k;
}

/*
 * Ridged noise: creases rather than lumps, which is what a skyline of crags is.
 * Four octaves, so one mass carries peaks at four sizes the way a real range
 * does in the scrolls - a long ridge with shoulders, notches and teeth on it.
 */
float crag(float x, float seed) {
  float v = 0.0;
  float a = 0.5;
  float f = 9.0;
  for (int i = 0; i < 4; i++) {
    v += a * (1.0 - abs(noise(vec2(x * f, seed)) * 2.0 - 1.0));
    f *= 2.23;
    a *= 0.53;
  }
  return v / 1.065 - 0.46;
}

/*
 * A range's skyline at x: the envelope of up to four summits, roughened by
 * crags in proportion to how high the mass stands, so the detail gathers at
 * the peaks and dies out where the range meets its own base. Pass a summit
 * parked off the frame (x = 99) to use fewer than four.
 */
float skyline(float x, vec3 a, vec3 b, vec3 c, vec3 d, float base, float seed, float rough) {
  /* Clamped to the range's own base where no summit reaches, never left to
     fall away: a skyline that drops off a cliff makes the slope's finite
     difference straddle it, and the ridge line spikes into a hairline column
     one pixel wide. At the base nothing is laid anyway: foot is zero. */
  float h = max(max(summit(x, a, base, seed), summit(x, b, base, seed + 1.3)),
                max(summit(x, c, base, seed + 2.7), summit(x, d, base, seed + 4.1)));
  h = max(h, base);
  return h + (h - base) * rough * crag(x, seed * 3.1);
}

/*
 * A brushed range. top is its ridge at this x and slope the ridge's slope.
 * Pigment is strands parallel to the ridge (hemp-fiber texture strokes), over a
 * continuous wash, falling off with depth into mist; where it thins the brush
 * grain shows. r is the bloom, 0..1.
 *
 * The wash behaves like water on paper rather than like a gradient, after the
 * three mechanisms of wet-in-wet: the wet front soaks down until the paper's
 * capillaries give out and halts on a jagged fibre line, not a curve; pigment
 * packs against that line as the front recedes (the backrun, the cauliflower
 * edge) and the middle of the wash is left lighter for it; and it pools where
 * the brush slowed, under the ridge and at the shallow saddles. Grain and
 * bleed - never white speckle punched through the pigment.
 */
void range(float top, float slope, float base, vec3 wash, vec3 strandInk, float dark, float fall, float strandW, float r, float seed) {
  if (top <= base) return;
  float depth = top - p.y;
  if (depth < -2.0 * px) return;
  float m = clamp(slope, -6.0, 6.0);
  float dn = max(depth, 0.0) / sqrt(1.0 + m * m);
  // The ridge sinks to nothing where it meets its own base.
  float foot = smoothstep(0.0, 0.078, top - base) * smoothstep(base - fall * 2.5, base + fall * 0.5, p.y);
  // Mist drifts over the lower slopes, so how far down the pigment reaches breathes.
  // Frequency, not style: at 2.5 the value noise's lattice fell on whole pixel
  // columns and drew a hairline down the wash.
  float mistLine = 0.75 + 0.5 * noise(vec2(p.x * 9.3 - uT * 0.04, p.y * 11.0 + seed));
  // How far the water got before the paper's capillaries gave out. The lobes of
  // soak are broad - a stroke wets a wide patch, it does not stripe - so this is
  // low frequency; the fine raggedness belongs to the edge, below.
  float fibre = fbm(vec2(p.x * 20.0, p.y * 6.5) + seed * 5.0);
  float reach = fall * mistLine * (0.55 + 0.9 * fibre);
  float u = max(depth, 0.0) / reach;
  float fade = exp(-u);
  // Backrun: the front halts on a jagged fibre line, packs pigment against it,
  // and leaves the middle of the wash lighter for what it carried out.
  float tooth = noise(vec2(p.x * 320.0, p.y * 130.0) + seed * 9.0);
  float ru = u + 0.16 * (tooth - 0.5) + 0.1 * (noise(vec2(p.x * 80.0, p.y * 30.0) + seed) - 0.5);
  float rim = exp(-7.0 * (ru - 1.0) * (ru - 1.0));
  float hollow = 1.0 - 0.32 * exp(-4.5 * (u - 0.5) * (u - 0.5));
  // Pooling: the brush slows under the ridge, and more where the ridge runs level.
  float pool = exp(-dn / (fall * 0.3)) * (0.3 + 0.7 * smoothstep(2.2, 0.25, abs(m)));
  // Bloom: a wet front spreads down from the ridge, darker at its edge.
  float v = u * 0.6 + 0.3 * (fibre - 0.5);
  float laid = smoothstep(v - 0.05, v + 0.05, r * 1.35 - 0.1);
  float wet = exp(-abs(r * 1.35 - 0.1 - v) / 0.06) * (1.0 - r);
  // The wash, as the frame brushes it: blotchy, with short vertical dry streaks.
  float t = fbm(vec2(p.x * 900.0 / (strandW * 14.0), p.y * 900.0 / (strandW * 22.0)) + seed);
  float streak = noise(vec2(gl_FragCoord.x / (2.6 * uDpr), gl_FragCoord.y / (13.0 * uDpr)) + seed);
  float body = (0.35 + 1.1 * pow(t, 1.4)) * (0.86 + 0.28 * streak);
  // Texture strokes: a few long fibres parallel to the ridge, close under it.
  float s1 = noise(vec2(dn / (strandW * px), (p.x + p.y) * 14.0 + seed));
  float strands = smoothstep(0.64, 0.85, s1) * exp(-max(depth, 0.0) / (fall * 0.45));
  float ridgeLine = exp(-dn / (1.4 * px)) * (0.75 + 0.25 * streak);
  // Granules: where the wash runs thin it survives only in the paper's tooth.
  float g = noise(gl_FragCoord.xy / (0.9 * uDpr) + seed * 17.0);
  // Brush grain where the wash runs thin at the foot: pigment, never holes punched through it.
  float gran = mix(0.55 + 0.45 * g, 1.0, smoothstep(0.06, 0.3, fade));
  float edge = smoothstep(-2.0 * px, 0.0, depth);
  float D = dark * foot * laid * edge;
  lay(wash, D * (body * fade * gran * hollow + 0.5 * rim * gran + 0.3 * wet));
  lay(strandInk, D * (strands * 0.5 + ridgeLine * 0.75 + 0.4 * pool + 0.3 * rim + 0.45 * wet * fade));
}

void main() {
  float H = uRes.y;
  float aspect = uRes.x / uRes.y;
  px = uDpr / H;
  p = gl_FragCoord.xy / H;
  vec2 css = gl_FragCoord.xy / uDpr;
  vec2 W = uRes / uDpr;

  // ---- the guard: ink thins round the slide's own words and the chrome ----
  // uBox already hugs the words, so it is used as it comes, with no margin added on top.
  vec2 s = vec2(gl_FragCoord.x / uRes.x, 1.0 - gl_FragCoord.y / uRes.y);
  float d = sdBox(s, uBox) * aspect;
  float dc = sdBox(css, vec4(40.0, 22.0, 136.0, 70.0));
  dc = min(dc, sdBox(css, vec4(W.x - 133.0, 22.0, W.x - 40.0, 70.0)));
  dc = min(dc, sdBox(css, vec4(W.x * 0.5 - 34.0, 30.0, W.x * 0.5 + 34.0, 62.0)));
  dc = min(dc, sdBox(css, vec4(W.x - 87.0, W.y - 62.0, W.x - 10.0, W.y - 18.0)));
  dc = min(dc, sdBox(css, vec4(0.0, W.y - 26.0, W.x, W.y)));
  guard = max(1.0 - smoothstep(0.0, 0.03, d), 1.0 - smoothstep(0.0, 14.0, dc));

  // ---- paper: cold-press tooth and a few long fibres ----
  paperL = toLin(uPaper);
  float tooth = fbm(css / 5.0);
  float fib = smoothstep(0.78, 0.95, noise(vec2(css.x / 60.0 + css.y / 9.0, css.y / 2.2 - css.x / 30.0)));
  col = paperL * (0.975 + 0.05 * tooth - 0.025 * fib);

  // ---- the sun, a pink disc brushed on first, fibre showing through ----
  vec2 sun = vec2(0.675 * aspect, 0.817);
  float sr = 0.044 * (0.4 + 0.6 * smoothstep(0.0, 1.0, rev(0.0, 0.8)));
  float ang = atan(p.y - sun.y, p.x - sun.x);
  float sedge = sr * (1.0 + 0.025 * (noise(vec2(ang * 5.0, 3.0)) - 0.5));
  float sd = length(p - sun);
  float sunD = (1.0 - smoothstep(sedge - 1.2 * px, sedge + 0.6 * px, sd)) * rev(0.0, 0.5);
  float sunF = 0.8 + 0.12 * noise(vec2(css.x / 1.5, css.y / 30.0)) + 0.08 * tooth;
  lay(uPink, sunD * sunF * 0.92);

  // The ranges, far to near, each guarded by the band of the frame it can reach,
  // so a pixel pays for the two or three standing over it rather than all seven.

  // ---- 1. the farthest haze: a low ridge right across, almost all mist ----
  if (p.y > 0.49 && p.y < 0.86) {
    float x = p.x / aspect * 1.778;
    float b = 0.681;
    float t0 = skyline(x, vec3(0.16, 0.792, 0.42), vec3(0.63, 0.760, 0.36), vec3(1.08, 0.806, 0.40), vec3(1.56, 0.772, 0.38), b, 1.0, 0.17);
    float t1 = skyline(x + 0.003, vec3(0.16, 0.792, 0.42), vec3(0.63, 0.760, 0.36), vec3(1.08, 0.806, 0.40), vec3(1.56, 0.772, 0.38), b, 1.0, 0.17);
    range(t0, (t1 - t0) / 0.003, b, mix(mix(uCyan, uCobalt, 0.5), uInk, 0.5), mix(uCobalt, uInk, 0.6), 0.2, 0.062, 5.6, rev(0.0, 0.95), 1.0);
  }
  // ---- 2. the left peaks, high and small, over the headline ----
  if (p.y > 0.49 && p.y < 0.92 && p.x < 0.92) {
    float b = 0.655;
    float t0 = skyline(p.x, vec3(0.211, 0.878, 0.206), vec3(0.478, 0.783, 0.172), vec3(0.044, 0.772, 0.133), vec3(0.639, 0.728, 0.128), b, 4.0, 0.25);
    float t1 = skyline(p.x + 0.003, vec3(0.211, 0.878, 0.206), vec3(0.478, 0.783, 0.172), vec3(0.044, 0.772, 0.133), vec3(0.639, 0.728, 0.128), b, 4.0, 0.25);
    range(t0, (t1 - t0) / 0.003, b, mix(uCobalt, uInk, 0.5), mix(uCobalt, uInk, 0.72), 0.42, 0.048, 2.9, rev(0.55, 1.5), 4.0);
  }
  // ---- 3. a distant cluster in the middle, behind the flock ----
  if (p.y > 0.46 && p.y < 0.84) {
    float x = p.x / aspect * 1.778;
    float b = 0.628;
    float t0 = skyline(x, vec3(0.86, 0.744, 0.167), vec3(1.03, 0.789, 0.139), vec3(1.20, 0.728, 0.122), vec3(99.0, 0.7, 0.1), b, 12.0, 0.27);
    float t1 = skyline(x + 0.003, vec3(0.86, 0.744, 0.167), vec3(1.03, 0.789, 0.139), vec3(1.20, 0.728, 0.122), vec3(99.0, 0.7, 0.1), b, 12.0, 0.27);
    range(t0, (t1 - t0) / 0.003, b, mix(mix(uCyan, uCobalt, 0.55), uInk, 0.42), mix(uCobalt, uInk, 0.6), 0.3, 0.052, 3.6, rev(0.55, 1.5), 12.0);
  }
  // ---- 4. a middle range on the left, across the far shore of the lake ----
  if (p.y > 0.18 && p.y < 0.42 && p.x < 1.25) {
    float x = p.x / aspect * 1.778;
    float b = 0.289;
    float t0 = skyline(x, vec3(0.06, 0.350, 0.25), vec3(0.33, 0.372, 0.22), vec3(0.60, 0.342, 0.21), vec3(99.0, 0.3, 0.1), b, 14.0, 0.3);
    float t1 = skyline(x + 0.003, vec3(0.06, 0.350, 0.25), vec3(0.33, 0.372, 0.22), vec3(0.60, 0.342, 0.21), vec3(99.0, 0.3, 0.1), b, 14.0, 0.3);
    range(t0, (t1 - t0) / 0.003, b, mix(mix(uCyan, uCobalt, 0.3), uInk, 0.3), mix(mix(uCyan, uCobalt, 0.5), uInk, 0.45), 0.3, 0.04, 4.3, rev(1.2, 2.15), 14.0);
  }
  // ---- 5. the qinglu range, blue-green, under the caption's right ----
  if (p.y > 0.18 && p.y < 0.5) {
    float x = p.x / aspect * 1.778;
    float b = 0.289;
    float t0 = skyline(x, vec3(0.956, 0.400, 0.244), vec3(1.244, 0.417, 0.267), vec3(1.511, 0.444, 0.222), vec3(0.800, 0.356, 0.15), b, 1.0, 0.3);
    float t1 = skyline(x + 0.003, vec3(0.956, 0.400, 0.244), vec3(1.244, 0.417, 0.267), vec3(1.511, 0.444, 0.222), vec3(0.800, 0.356, 0.15), b, 1.0, 0.3);
    range(t0, (t1 - t0) / 0.003, b, mix(mix(uCyan, uCobalt, 0.28), uInk, 0.14), mix(mix(uCyan, uCobalt, 0.5), uInk, 0.35), 0.42, 0.045, 4.3, rev(1.2, 2.15), 21.0);
  }
  // ---- 6. the great peak at the right ----
  if (p.y > 0.0 && p.x > aspect - 0.68) {
    float x = p.x - aspect;
    float b = 0.244;
    float t0 = skyline(x, vec3(-0.156, 0.889, 0.3), vec3(0.14, 0.62, 0.34), vec3(-0.4, 0.578, 0.16), vec3(99.0, 0.5, 0.1), b, 7.0, 0.34);
    float t1 = skyline(x + 0.003, vec3(-0.156, 0.889, 0.3), vec3(0.14, 0.62, 0.34), vec3(-0.4, 0.578, 0.16), vec3(99.0, 0.5, 0.1), b, 7.0, 0.34);
    range(t0, (t1 - t0) / 0.003, b, mix(uCobalt, uInk, 0.6), mix(uCobalt, uInk, 0.82), 0.75, 0.085, 2.1, rev(1.9, 2.85), 7.0);
  }
  // ---- 7. the ink headland standing in the water, right ----
  if (p.y < 0.42 && p.x > aspect - 0.42) {
    float x = p.x - aspect;
    float b = 0.144;
    float t0 = skyline(x, vec3(-0.078, 0.389, 0.211), vec3(99.0, 0.3, 0.1), vec3(99.0, 0.3, 0.1), vec3(99.0, 0.3, 0.1), b, 9.0, 0.36);
    float t1 = skyline(x + 0.003, vec3(-0.078, 0.389, 0.211), vec3(99.0, 0.3, 0.1), vec3(99.0, 0.3, 0.1), vec3(99.0, 0.3, 0.1), b, 9.0, 0.36);
    float lift = smoothstep(0.1, 0.19, p.y);
    float keepH = guard;
    guard = max(guard, 1.0 - lift);
    range(t0, (t1 - t0) / 0.003, b, uInk, uInk, 1.25, 0.065, 1.0, rev(2.6, 3.45), 9.0);
    guard = keepH;
  }

  // ---- the lake: long broken dry strokes on a slow swell ----
  if (p.y < 0.3) {
    // The swell: two slow waves, so the bands of ripple rise and fall as they drift.
    float swell = 0.0055 * sin(p.x * 5.3 - uT * 0.5) + 0.0026 * sin(p.x * 12.7 + uT * 0.29);
    float yy = p.y - swell * smoothstep(0.0, 0.3, p.y);
    // The lines crowd toward the far shore the way a flat plane foreshortens,
    // so the water lies down instead of standing up as a band of dashes.
    float ry = pow(clamp(yy / 0.3, 0.0, 1.0), 1.5) * 52.0;
    float row = floor(ry);
    float rowY = fract(ry);
    float off = hash(vec2(row, 3.0)) * 9.0 + uT * (0.008 + 0.024 * hash(vec2(row, 4.0)));
    float sx = (p.x + off) / 0.54;
    float cell = floor(sx);
    float h = hash(vec2(row, cell));
    float u = fract(sx);
    float a = fract(h * 13.7) * 0.4;
    // Long: one drag of a dry side-brush, not a dash.
    float len = 0.2 + 0.78 * fract(h * 71.3);
    float inStroke = smoothstep(a, a + 0.012, u) * (1.0 - smoothstep(a + len - 0.05, a + len, u));
    // A line is the same hair thick wherever it is: the rows spread out toward
    // the near edge, and a fraction-of-a-row thickness would blur into bands.
    float w = clamp(0.42 * sqrt(clamp(yy / 0.3, 0.0, 1.0)), 0.07, 0.8);
    float line = 1.0 - smoothstep(w * 0.45, w, abs(rowY - 0.5) * 2.0);
    // Flying white: the bristles skip, so the stroke is broken all along its length.
    float skip = 0.3 + 0.7 * smoothstep(0.38, 0.6, noise(vec2(p.x * 210.0, row * 7.0)));
    float on = step(0.4, h) * inStroke * line * skip;
    on *= smoothstep(0.3, 0.27, p.y) * rev(3.1, 4.0);
    lay(mix(uCobalt, uInk, 0.6), on * (0.1 + 0.24 * fract(h * 31.1)));
  }

  // ---- the near shore, lower left: an ink bank in dry horizontal strokes ----
  if (p.x < 0.72 && p.y - uLift < 0.16) {
    vec2 p = vec2(p.x, p.y - uLift);
    float k = clamp(p.x / 0.622, 0.0, 1.0);
    float top = 0.131 - pow(k, 3.0) * 0.053 + (fbm(vec2(p.x * 30.0, 4.0)) - 0.5) * 0.016;
    float bottom = 0.076 + 0.006 * (noise(vec2(css.x / 40.0, 2.0)) - 0.5);
    float inBank = smoothstep(-1.0 * px, 0.5 * px, top - p.y) * smoothstep(-1.0 * px, 1.0 * px, p.y - bottom);
    // Drawn left to right in one stroke; the brush runs dry toward its end.
    float sweep = smoothstep(p.x - 0.05, p.x + 0.05, rev(4.0, 4.9) * 0.8);
    float dryness = smoothstep(0.35, 0.68, p.x) + smoothstep(0.012, 0.0, p.y - bottom) * 0.6;
    float streak = noise(vec2(css.x / 70.0, css.y / 1.3));
    float dry = smoothstep(dryness * 0.9 - 0.15, dryness * 0.9 + 0.1, streak);
    // Flying white: thin gaps where the bristles parted, all along the stroke.
    dry *= 1.0 - 0.75 * smoothstep(0.74, 0.82, noise(vec2(css.x / 160.0, css.y / 1.1)));
    float tipOut = 1.0 - smoothstep(0.55, 0.64, p.x);
    lay(uInk, inBank * sweep * (0.98 * dry + 0.15) * mix(1.0, 0.0, 1.0 - tipOut));
  }

  // ---- the seal, pressed last ----
  {
    // Clear of Next however short the window: at least 104 CSS px up.
    vec2 q = (p - vec2(aspect - 0.1, max(0.122, 104.0 / W.y))) / 0.022;
    float inSeal = step(abs(q.x), 1.0) * step(abs(q.y), 1.0);
    float frame = step(abs(max(abs(q.x), abs(q.y)) - 0.75), 0.06);
    float cross = step(abs(q.x), 0.055) * step(abs(q.y), 0.5) + step(abs(q.y), 0.055) * step(abs(q.x), 0.5);
    float worn = step(0.84, noise(css / 2.2)) * 0.5 + 0.12 * noise(css / 0.9);
    float press = smoothstep(6.6, 6.85, uP);
    float D = inSeal * (1.0 - clamp(frame + cross, 0.0, 1.0)) * (1.0 - worn) * press;
    // The seal is the one mark the guard must not erase, and it sits clear of the chrome.
    float keepS = guard;
    guard = 0.0;
    lay(uPink, D * 1.05);
    guard = keepS;
  }

  gl_FragColor = vec4(toS(clamp(col, 0.0, 1.0)), 1.0);
}
`

// ---------------------------------------------------------------- the mist

const MIST_VS = /* glsl */ `
attribute vec4 aSeed;
attribute float aSpeed;
uniform float uAspect, uT, uDpr, uFade;
varying float vA;
void main() {
  float x = fract(aSeed.x + aSpeed * uT) * 1.2 - 0.1;
  float y = aSeed.y + 0.006 * sin(uT * 0.15 + aSeed.x * 40.0);
  // The banks lie between the ranges and stop short of the right-hand peaks: their wash dissolves on
  // its own, and wisps over the headland or the great peak's body read as holes in the ink.
  vA = aSeed.w * uFade * (1.0 - smoothstep(0.76, 0.84, x));
  gl_Position = vec4(x * 2.0 - 1.0, y * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = aSeed.z * uDpr;
}
`
const MIST_FS = /* glsl */ `
precision highp float;
uniform vec3 uPaper;
varying float vA;
void main() {
  // A wisp: a soft horizontal ellipse inside the point's square.
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = length(q * vec2(1.0, 2.4));
  float a = vA * (1.0 - smoothstep(0.35, 1.0, r));
  if (a < 0.004) discard;
  gl_FragColor = vec4(uPaper, a);
}
`

// ---------------------------------------------------------------- the pines

const BRANCH_VS = /* glsl */ `
attribute vec3 aStroke;
uniform float uAspect, uLift;
varying vec3 vStroke;
void main() {
  vStroke = aStroke;
  gl_Position = vec4(position.x / uAspect * 2.0 - 1.0, (position.y + uLift) * 2.0 - 1.0, 0.0, 1.0);
}
`
const BRANCH_FS = /* glsl */ `
precision highp float;
uniform vec3 uInk;
uniform float uGrow;
varying vec3 vStroke;
${NOISE}
void main() {
  float side = vStroke.x;
  float along = vStroke.y;
  float a = 1.0 - smoothstep(0.55, 1.0, abs(side));
  // Streaks along the stroke, and flying white where the brush ran dry at the edges.
  a *= 0.78 + 0.3 * noise(vec2(along * 40.0, side * 2.5));
  float dry = step(0.25, noise(vec2(along * 160.0, side * 4.0)));
  a *= mix(1.0, dry, smoothstep(0.25, 0.9, abs(side)));
  a *= smoothstep(vStroke.z, vStroke.z + 0.03, uGrow);
  if (a < 0.004) discard;
  gl_FragColor = vec4(uInk, clamp(a, 0.0, 1.0));
}
`

const DAB_VS = /* glsl */ `
attribute vec2 aDab;
uniform float uAspect, uDpr, uGrow, uLift;
varying float vA;
varying float vSeed;
void main() {
  vA = aDab.y * smoothstep(position.z, position.z + 0.04, uGrow);
  vSeed = fract(position.x * 97.3 + position.y * 41.1) * 50.0;
  gl_Position = vec4(position.x / uAspect * 2.0 - 1.0, (position.y + uLift) * 2.0 - 1.0, 0.0, 1.0);
  // Swells a little as it is dabbed on.
  gl_PointSize = aDab.x * uDpr * (0.6 + 0.4 * smoothstep(position.z, position.z + 0.08, uGrow));
}
`
const DAB_FS = /* glsl */ `
precision highp float;
uniform vec3 uInk;
varying float vA;
varying float vSeed;
${NOISE}
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  // A ragged blot, flatter than tall, its edge broken by the paper.
  float r = length(q * vec2(1.0, 1.7)) + 0.45 * (noise(gl_PointCoord * 5.0 + vSeed) - 0.5);
  float a = vA * (1.0 - smoothstep(0.55, 0.95, r));
  a *= 0.7 + 0.3 * noise(gl_PointCoord * 13.0 + vSeed);
  if (a < 0.004) discard;
  gl_FragColor = vec4(uInk, a);
}
`

// ---------------------------------------------------------------- the birds

const BIRD_VS = /* glsl */ `
attribute vec4 aBird;
uniform float uAspect, uT, uDpr, uFade;
varying float vA;
varying float vFlap;
void main() {
  // Two flocks, half a crossing apart, each shrinking into the distance toward the sun.
  float s = fract(uT / 26.0 + position.z * 0.5 + 0.08);
  vec2 from = vec2(0.36 * uAspect, 0.8);
  vec2 to = vec2(0.6 * uAspect, 0.835);
  float scale = mix(1.0, 0.4, s);
  vec2 c = mix(from, to, s * (2.0 - s) * 0.85 + s * 0.15);
  vec2 at = c + position.xy * scale + 0.004 * vec2(sin(uT * 0.7 + aBird.x * 5.0), cos(uT * 0.9 + aBird.x * 3.0));
  vA = smoothstep(0.0, 0.08, s) * (1.0 - smoothstep(0.78, 0.98, s)) * uFade;
  vFlap = sin(uT * (5.5 + aBird.y) + aBird.x * 6.283);
  gl_Position = vec4(at.x / uAspect * 2.0 - 1.0, at.y * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = aBird.z * scale * uDpr;
}
`
const BIRD_FS = /* glsl */ `
precision highp float;
uniform vec3 uInk;
varying float vA;
varying float vFlap;
float seg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a; vec2 ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  q.y = -q.y;
  // Two wings, each bent at the wrist, beating up and down.
  float up = 0.35 * vFlap;
  vec2 wristL = vec2(-0.42, 0.12 + up);
  vec2 wristR = vec2(0.42, 0.12 + up);
  vec2 tipL = vec2(-0.92, 0.05 + 1.6 * up);
  vec2 tipR = vec2(0.92, 0.05 + 1.6 * up);
  vec2 body = vec2(0.0, -0.05);
  float d = min(min(seg(q, body, wristL), seg(q, wristL, tipL)), min(seg(q, body, wristR), seg(q, wristR, tipR)));
  float w = 0.13 - 0.06 * smoothstep(0.3, 0.9, abs(q.x));
  float a = vA * (1.0 - smoothstep(w * 0.6, w, d));
  if (a < 0.004) discard;
  gl_FragColor = vec4(uInk, a);
}
`

// ---------------------------------------------------------------- geometry

interface Pine {
  /** Triangles: x, y per vertex in frame units, left-anchored. */
  pos: number[]
  /** side (-1..1), arc length, growth order. */
  stroke: number[]
  /** Foliage dabs: x, y, order. */
  dabPos: number[]
  /** size (CSS px), alpha. */
  dab: number[]
}

/**
 * An umbrella pine as the frame paints it: a leaning trunk, five branches fanned
 * upward that level off, each forking once, a flat pad of foliage at every tip.
 */
function pine(root: [number, number], h: number, lean: number, seed: number, out: Pine): void {
  const r = rng(seed)
  const ribbon = (
    a: [number, number],
    b: [number, number],
    bend: number,
    w0: number,
    w1: number,
    o0: number,
    o1: number
  ): void => {
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const len = Math.hypot(dx, dy) || 1e-6
    const nx = -dy / len
    const ny = dx / len
    const cx = (a[0] + b[0]) / 2 + nx * bend * len
    const cy = (a[1] + b[1]) / 2 + ny * bend * len
    const steps = 8
    const rail: number[][] = []
    let arc = 0
    let prev: [number, number] = a
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const x = (1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * cx + t * t * b[0]
      const y = (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * cy + t * t * b[1]
      const tx = 2 * (1 - t) * (cx - a[0]) + 2 * t * (b[0] - cx)
      const ty = 2 * (1 - t) * (cy - a[1]) + 2 * t * (b[1] - cy)
      const tl = Math.hypot(tx, ty) || 1e-6
      arc += Math.hypot(x - prev[0], y - prev[1])
      prev = [x, y]
      const w = (w0 + (w1 - w0) * t) / 2
      rail.push([x, y, -ty / tl, tx / tl, w, arc, o0 + (o1 - o0) * t])
    }
    for (let i = 0; i < steps; i++) {
      const [p, q] = [rail[i], rail[i + 1]]
      const v = (s: number[], side: number): void => {
        out.pos.push(s[0] + s[2] * s[4] * side, s[1] + s[3] * s[4] * side, 0)
        out.stroke.push(side, s[5] + seed, s[6])
      }
      v(p, -1)
      v(p, 1)
      v(q, 1)
      v(p, -1)
      v(q, 1)
      v(q, -1)
    }
  }
  const at = (o: [number, number], ang: number, len: number): [number, number] => [
    o[0] + Math.sin(ang) * len,
    o[1] + Math.cos(ang) * len
  ]
  const pad = (c: [number, number], w: number, order: number): void => {
    const n = 150
    for (let i = 0; i < n; i++) {
      // Fuller on top and in the middle, ragged underneath.
      const u = (r() * 2 - 1) * Math.sqrt(r())
      const v = (r() - 0.62) * 0.9
      out.dabPos.push(c[0] + u * w * 0.55, c[1] + v * w * 0.32 * (1 - 0.5 * Math.abs(u)), order)
      out.dab.push(5 + r() * 13, 0.22 + r() * 0.5)
    }
  }
  const trunkTop = at(root, lean, h * 0.55)
  ribbon(root, trunkTop, lean > 0 ? -0.12 : 0.12, h * 0.05, h * 0.03, 0, 0.42)
  const mains = 5
  for (let i = 0; i < mains; i++) {
    const f = i / (mains - 1)
    const ang = -1.15 + 2.2 * f + lean * 0.4 + (r() - 0.5) * 0.2
    const len = h * (0.3 + 0.16 * Math.abs(f - 0.5) * 2) * (0.85 + r() * 0.3)
    const end = at(trunkTop, ang, len)
    ribbon(trunkTop, end, (f - 0.5) * 0.7, h * 0.03, h * 0.016, 0.42, 0.7)
    for (const sgn of [-1, 1]) {
      // Forks bend toward level: the canopy is a flat umbrella, not a ball.
      const a2 = ang + sgn * (0.3 + r() * 0.25) + (ang > 0 ? 0.25 : -0.25)
      const tip = at(end, a2, h * (0.14 + r() * 0.1))
      ribbon(end, tip, sgn * 0.2, h * 0.014, h * 0.006, 0.7, 0.88)
      pad([tip[0], tip[1] + h * 0.02], h * (0.32 + r() * 0.14), 0.84 + r() * 0.08)
    }
  }
}

/** Mist wisps in bands across the feet of the ranges and over the lake, clumped so they drift as banks. */
function mist(n: number): { seed: Float32Array; speed: Float32Array } {
  const r = rng(1410)
  // [y, spread, weight, speed (width per second), size]
  const bands: [number, number, number, number, number][] = [
    [0.69, 0.035, 0.24, 0.006, 1],
    [0.64, 0.04, 0.12, 0.0045, 1.1],
    [0.32, 0.03, 0.2, 0.008, 1],
    [0.24, 0.035, 0.14, 0.01, 0.9]
  ]
  const total = bands.reduce((s, b) => s + b[2], 0)
  const seed = new Float32Array(n * 4)
  const speed = new Float32Array(n)
  const clumps = bands.map(() => Array.from({ length: 7 }, () => r()))
  for (let i = 0; i < n; i++) {
    let pick = r() * total
    let k = 0
    while (k < bands.length - 1 && pick > bands[k][2]) pick -= bands[k++][2]
    const [y, spread, , sp, size] = bands[k]
    const c = clumps[k][Math.floor(r() * 7)]
    const g = (r() + r() + r() - 1.5) / 1.5
    seed[i * 4] = (c + g * 0.09 + 1) % 1
    seed[i * 4 + 1] = y + (r() + r() - 1) * spread * (1 - 0.6 * Math.abs(g))
    // Wide and very faint: a wisp has to read as haze lying over the wash. Small
    // and opaque, they read as white speckle punched through the pigment, which
    // is the one thing ink must never do.
    seed[i * 4 + 2] = (11 + r() * 26) * size
    seed[i * 4 + 3] = 0.07 + r() * 0.13
    speed[i] = sp * (0.85 + r() * 0.3)
  }
  return { seed, speed }
}

const course: SceneFactory = (ctx) => {
  const { renderer } = ctx
  const hues = ctx.palette.hues
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const scene = new Scene()

  const aspect = { value: Math.max(ctx.width, 1) / Math.max(ctx.height, 1) }
  const dpr = { value: renderer.getPixelRatio() }
  const res = { value: new Vector2(1, 1) }
  /** Raises the near shore so it stays clear of Back in a short window: its foot at least 76 CSS px up. */
  const lift = { value: 0 }
  const clock = { value: 0 }
  const paintClock = { value: 0 }
  const grow = { value: 0 }
  const mistFade = { value: 0 }
  const birdFade = { value: 0 }
  const paper = { value: rgb(ctx.palette.background) }
  const ink = { value: rgb(hues.ink) }
  const box = ctx.textBox
  const setSize = (w: number, h: number): void => {
    const W = Math.max(w, 1)
    const H = Math.max(h, 1)
    aspect.value = W / H
    dpr.value = renderer.getPixelRatio()
    res.value.set(W * dpr.value, H * dpr.value)
    lift.value = Math.max(0, 76 / H - 0.076)
  }
  setSize(ctx.width, ctx.height)

  const owned: { dispose(): void }[] = []
  const add = (geo: BufferGeometry, mat: ShaderMaterial, order: number, points: boolean): void => {
    owned.push(geo, mat)
    const obj = points ? new Points(geo, mat) : new Mesh(geo, mat)
    obj.frustumCulled = false
    obj.renderOrder = order
    scene.add(obj)
  }
  const mat = (
    vertexShader: string,
    fragmentShader: string,
    uniforms: Record<string, { value: unknown }>,
    blend: boolean
  ): ShaderMaterial =>
    new ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms,
      transparent: blend,
      side: DoubleSide,
      depthTest: false,
      depthWrite: false
    })

  // The paper and everything painted on it: one full-screen triangle.
  const tri = new BufferGeometry()
  tri.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)
  )
  add(
    tri,
    mat(
      PAPER_VS,
      PAPER_FS,
      {
        uRes: res,
        uDpr: dpr,
        uT: clock,
        uP: paintClock,
        uLift: lift,
        uBox: { value: new Vector4(box.left, box.top, box.right, box.bottom) },
        uPaper: paper,
        uInk: ink,
        uCyan: { value: rgb(hues.cyan) },
        uCobalt: { value: rgb(hues.cobalt) },
        uPink: { value: rgb(hues.pink) }
      },
      false
    ),
    0,
    false
  )

  // Mist, over the ranges and under the pines.
  const m = mist(MIST)
  const mistGeo = new BufferGeometry()
  mistGeo.setAttribute('position', new BufferAttribute(new Float32Array(MIST * 3), 3))
  mistGeo.setAttribute('aSeed', new BufferAttribute(m.seed, 4))
  mistGeo.setAttribute('aSpeed', new BufferAttribute(m.speed, 1))
  add(
    mistGeo,
    mat(
      MIST_VS,
      MIST_FS,
      { uAspect: aspect, uT: clock, uDpr: dpr, uFade: mistFade, uPaper: paper },
      true
    ),
    1,
    true
  )

  // Two pines on the near shore, placed from the left edge.
  const pines: Pine = { pos: [], stroke: [], dabPos: [], dab: [] }
  pine([0.144, 0.118], 0.2, -0.18, 11, pines)
  pine([0.422, 0.106], 0.15, 0.08, 23, pines)
  const branchGeo = new BufferGeometry()
  branchGeo.setAttribute('position', new BufferAttribute(new Float32Array(pines.pos), 3))
  branchGeo.setAttribute('aStroke', new BufferAttribute(new Float32Array(pines.stroke), 3))
  add(
    branchGeo,
    mat(BRANCH_VS, BRANCH_FS, { uAspect: aspect, uInk: ink, uGrow: grow, uLift: lift }, true),
    2,
    false
  )
  const dabGeo = new BufferGeometry()
  dabGeo.setAttribute('position', new BufferAttribute(new Float32Array(pines.dabPos), 3))
  dabGeo.setAttribute('aDab', new BufferAttribute(new Float32Array(pines.dab), 2))
  add(
    dabGeo,
    mat(DAB_VS, DAB_FS, { uAspect: aspect, uDpr: dpr, uGrow: grow, uInk: ink, uLift: lift }, true),
    3,
    true
  )

  // The birds: offsets in a loose rising skein, which flock, flap speed and size.
  const r = rng(77)
  const birdPos = new Float32Array(BIRDS * 3)
  const birdAttr = new Float32Array(BIRDS * 4)
  for (let i = 0; i < BIRDS; i++) {
    const u = r()
    birdPos[i * 3] = (u - 0.5) * 0.26
    birdPos[i * 3 + 1] = (r() - 0.5) * 0.11 + (u - 0.5) * 0.04
    birdPos[i * 3 + 2] = i % 2
    birdAttr[i * 4] = r()
    birdAttr[i * 4 + 1] = r() * 1.5
    birdAttr[i * 4 + 2] = 20 + r() * 12
  }
  const birdGeo = new BufferGeometry()
  birdGeo.setAttribute('position', new BufferAttribute(birdPos, 3))
  birdGeo.setAttribute('aBird', new BufferAttribute(birdAttr, 4))
  add(
    birdGeo,
    mat(
      BIRD_VS,
      BIRD_FS,
      { uAspect: aspect, uT: clock, uDpr: dpr, uFade: birdFade, uInk: ink },
      true
    ),
    4,
    true
  )

  const ease = (x: number, a: number, b: number): number => {
    const c = Math.min(1, Math.max(0, (x - a) / (b - a)))
    return c * c * (3 - 2 * c)
  }
  let skipped = false
  let skipFrom: { s: number; p: number } | null = null
  const draw = (paintS: number, driftS: number): void => {
    paintClock.value = paintS
    clock.value = driftS
    grow.value = ease(paintS, 4.6, 6.1)
    mistFade.value = ease(paintS, 0.4, 2.4)
    birdFade.value = ease(paintS, 5.4, 6.4)
    renderer.render(scene, camera)
  }

  return {
    introMs: INTRO_MS,
    frame: (t) => {
      const s = Math.max(0, t) / 1000
      let paint = Math.min(PAINTED, s * PAINT_RATE)
      if (skipped) {
        skipFrom ??= { s, p: paint }
        const k = ease(s, skipFrom.s, skipFrom.s + SKIP_S)
        paint = Math.max(paint, skipFrom.p + (PAINTED - skipFrom.p) * k)
      }
      draw(paint, s)
    },
    still: () => draw(PAINTED, STILL_T),
    skipIntro: () => {
      skipped = true
    },
    resize: setSize,
    dispose: () => {
      for (const o of owned) o.dispose()
      owned.length = 0
      scene.clear()
    }
  }
}

export default course
