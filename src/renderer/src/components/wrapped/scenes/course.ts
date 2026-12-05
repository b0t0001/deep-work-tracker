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
import { lineRects } from '../contrast'
import { rng, warmUp } from '../sceneKitA'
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
uniform vec3 uPaper, uInk, uPink;
// Four masses a range: centre, crown, half-width, shoulder power.
uniform vec4 uM[28];
// base, seed, rough, how x is measured | dark, fall, rock, paint-in start
// | paint-in end, band bottom, band top, band x edge
uniform vec4 uRa[7], uRb[7], uRc[7];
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
  /*
   * 0.95, not the 0.82 this carried while the value was a wash. The strokes
   * are the value now and they put about three times the ink behind the words
   * that the ramp did, which is invisible at most sizes and not at all of
   * them: at 1900x1000 the mid ranges stand right behind MATH 1410, and the
   * headline measured 7.22 before this scene was rebuilt and 4.37 after, under
   * the 4.5 the story check holds every slide to. 0.95 leaves the same ink in
   * the margin that 0.82 left when there was a third as much of it. It is a
   * dimming of this scene's own light inside the measured text margin, which
   * is the one way a scene may protect contrast - not a plate or a scrim.
   */
  col *= exp(-k * D * (1.0 - 0.95 * guard));
}

float sdBox(vec2 q, vec4 r) {
  vec2 d = max(r.xy - q, q - r.zw);
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

/*
 * One rocky mass of a range: a broad body with a rounded crown and shoulders
 * that fall away steeply. m is (centre, crown height, half width, crown
 * flatness). Deliberately not a cone - a cone drawn from an apex outward has
 * two ruled flanks, which is exactly what reads as angular. The crown is cut
 * about by crags below, so one mass carries several crests.
 */
float mass(float x, vec4 m, float base, float seed) {
  float u = (x - m.x) / m.z;
  if (abs(u) >= 1.0) return base;
  return base + (m.y - base) * pow(1.0 - u * u, m.w);
}

/*
 * The crag field: ridged noise (creases, not lumps) over five octaves starting
 * low, so the crest line wanders and doubles back, carries shoulders, notches
 * and secondary peaks, and only then small teeth. About -0.47 .. 0.47.
 */
float crag(float x, float seed) {
  float v = 0.0;
  float a = 0.5;
  float f = 3.4;
  for (int i = 0; i < 5; i++) {
    v += a * (1.0 - abs(noise(vec2(x * f, seed)) * 2.0 - 1.0));
    f *= 2.17;
    a *= 0.55;
  }
  return v / 1.12 - 0.47;
}

/*
 * A range's skyline at x: the envelope of up to four masses, then crags taking
 * a large share of the height - large, because a dome with small teeth on it is
 * still a dome. Pass a mass parked off the frame (x = 99) to use fewer.
 *
 * Clamped to the range's own base where no mass reaches, never left to fall
 * away: a skyline that drops off a cliff makes the slope's finite difference
 * straddle it, and the ridge line spikes into a hairline one pixel wide. At the
 * base nothing is laid anyway: foot is zero.
 */
float skyline(float x, vec4 a, vec4 b, vec4 c, vec4 d, float base, float seed, float rough, out float env) {
  float h = max(max(mass(x, a, base, seed), mass(x, b, base, seed + 1.3)),
                max(mass(x, c, base, seed + 2.7), mass(x, d, base, seed + 4.1)));
  h = max(h, base);
  // The envelope before the crags: the mountain's bulk, with none of its teeth.
  // It is what the strokes are aimed by, and it costs nothing to hand back here
  // - a third call to find it would be a third inlined copy of this function.
  env = h;
  return h + (h - base) * rough * crag(x, seed * 3.1);
}

/*
 * A brushed range: an outlined mass filled with cun texture strokes, which is
 * how rock is drawn in these paintings. A smooth gradient inside the form is
 * the thing that reads as airbrush, however well its edges behave. Two kinds,
 * mixed by rock:
 *
 *  - hemp-fibre: a dry brush laid on and pulled along the fall line, long,
 *    slightly sinuous and broken, for earthen slopes. The stroke phase runs
 *    along the ridge direction, so the strokes themselves run down it.
 *  - axe-cut: the side of the brush dragged obliquely, short blunt staccato
 *    marks, for hard fissured faces. One to a cell, and not every cell.
 *
 * Under them a pale wash, never instead of them. The marks crowd under the
 * crest and thin downslope until the mass dissolves into mist well above its
 * own base: in the reference the mist is the subject and the mountains are what
 * interrupt it. Everything here stays pale - only the near shore, the pines and
 * the headland are allowed to go dark.
 */
/*
 * A comb of fall-line strands: long, slightly wavy, broken along their length,
 * which is the hemp-fibre stroke an earthen slope is drawn with.
 *
 * A cell cannot draw one. A stroke longer than its cell is clipped by it and
 * the clip is square, so a long mark laid at an angle comes out as a short
 * dash and a face of them reads as typewriting on a grid. A phase field has no
 * cells to be clipped by: n is the direction across the strands and t along
 * them, and where the frame turns the strand simply bends with it.
 */
float strand(vec2 q, float sp, float sd, vec2 n, vec2 t) {
  float a = dot(q, t);
  // The line wanders as it runs, by most of a spacing, so two neighbors are
  // never parallel for long. A comb of parallel lines is the rain this scene
  // keeps growing; a brush does not rule lines.
  float ph = (dot(q, n) + sp * 0.75 * (noise(vec2(a * 6.0, sd)) - 0.5)) / sp;
  float id = floor(ph);
  float j = hash(vec2(id, sd));
  float w = 0.28 + 0.46 * j;
  float line = 1.0 - smoothstep(w, w + 0.3, abs(fract(ph) - 0.5) * 2.0);
  // A stroke has a beginning and an end. The run is cut into lengths of about
  // twenty spacings and most of them are left unpainted, so a face carries
  // separate strokes of different lengths rather than one continuous comb.
  float seg = floor(a / (sp * 19.0) + j * 4.0);
  line *= step(0.46, hash(vec2(id * 3.1 + sd, seg)));
  // The brush skips and runs out inside a stroke: flying white, not a dotted
  // line.
  line *= smoothstep(0.26, 0.66, noise(vec2(id * 4.1 + sd, a * 46.0)));
  // And it is not reloaded between strokes, so weight varies line to line.
  return line * (0.4 + 0.95 * hash(vec2(id, sd + 17.0)));
}

/*
 * One cun mark: a square cell of side s holds at most one stroke, jittered well
 * inside it and varied in length, width and slant so no lattice shows. The
 * stroke is laid along th, an angle measured from straight down the screen.
 *
 * The cell grid stays in screen coordinates and only the MARK turns. Turning
 * the grid instead - laying the cells out in a frame aligned to the ridge - is
 * what the last two attempts did, and it cannot work: the frame turns from one
 * pixel to the next, so the lattice shears, and a cell squeezed to a fraction
 * of its width draws its stroke as a long thin hair. A whole face of those is
 * the rain this scene keeps growing. A rigid grid cannot shear, and an angle
 * that drifts a little across one cell only bends the stroke, which a brush
 * does anyway.
 */
float cunMark(vec2 q, float s, float sd, float th, float len) {
  vec2 g = q / s + sd;
  vec2 cl = floor(g);
  vec2 fr = fract(g) - 0.5 - (vec2(hash(cl + sd), hash(cl + sd + 7.0)) - 0.5) * 0.72;
  float an = th + (hash(cl + sd + 3.0) - 0.5) * 0.75;
  vec2 d = vec2(fr.x * cos(an) - fr.y * sin(an), fr.x * sin(an) + fr.y * cos(an));
  float L = len * (0.65 + 0.7 * hash(cl + sd + 13.0));
  float W = 0.12 + 0.17 * hash(cl + sd + 19.0);
  float mark = (1.0 - smoothstep(W * 0.45, W, abs(d.x))) * (1.0 - smoothstep(L * 0.55, L, abs(d.y)));
  // A brush does not reload between strokes, so a passage carries dark marks
  // and spent ones side by side. All one weight reads as print, not ink.
  return mark * step(0.4, hash(cl + sd + 29.0)) * (0.22 + 0.6 * hash(cl + sd + 37.0));
}

/*
 * A range: a wandering crest, and under it a face built from cun (皴) strokes.
 *
 * The strokes ARE the value. A dark passage is dark because many marks overlap
 * on it and a pale one has bare paper between few, so the wash underneath is
 * nearly flat and carries almost nothing. Drawn the other way round - a smooth
 * ramp with marks scattered over it - the marks decorate the form instead of
 * building it, and the mass reads as shaded paper. Overlapping layers at two
 * spacings are what give a passage somewhere to get darker.
 *
 * Every mark is AIMED by the form and SPACED on the screen. Which way a stroke
 * lies comes from the mass under it; where it sits comes from a grid or a phase
 * that does not turn. Spacing the marks in the aimed frame instead is what both
 * earlier attempts did, and it is what tore them into hairs.
 *
 * The outline is firm where the form is nearest and stops existing where the
 * mass meets mist, with its weight varying along its length. A continuous line
 * of even weight is exactly what makes a frame of these read as stacked paper
 * cut-outs, and no edge in the reference is continuous.
 *
 * Everything here stays pale - only the near shore, the pines and the headland
 * are allowed to go dark.
 */
void range(float top, float slope, float bulk, float base, float dark, float fall, float rock, float r, float seed) {
  if (top <= base) return;
  float depth = top - p.y;
  if (depth < -0.03) return;
  float m = clamp(slope, -6.0, 6.0);
  float sc = sqrt(1.0 + m * m);
  float dn = max(depth, 0.0) / sc;
  float foot = smoothstep(0.0, 0.05, top - base);

  // How far down the rock is drawn before the mist takes it: a wandering line,
  // so a mass dissolves unevenly rather than ending.
  float mistLine = 0.62 + 0.78 * fbm(vec2(p.x * 7.3 - uT * 0.03, p.y * 9.0 + seed));
  float u = max(depth, 0.0) / (fall * mistLine);
  float fade = exp(-u * 1.25);

  /*
    * Which way the strokes lie, and this is the whole subject of this scene.
    *
    * It is taken from bulk: the slope of the crag-free envelope, which is the
    * mass of the mountain this pixel sits on. The fall line runs square across
    * the ridge and downward, so it stands up under a summit and leans inward on
    * each flank - the marks fan out of every peak, and where two masses meet
    * they cross. That is how a brush combs a mountain, and it is why the field
    * has to come from the form: it has a different answer in every passage.
    *
    * Two other answers have been tried and neither may come back. The drawn
    * skyline's own finite difference is the crag, not the mass - it saturates
    * nearly everywhere, so every mark stood on end. One slow-turning noise
    * field laid across the whole picture fails the other way: being coherent
    * from one side of the frame to the other, it combs every mark into the same
    * swirls as its neighbors, which is wood grain, not ink.
    *
    * Squashed, not clamped. A dome's slope runs away to infinity where it meets
    * its own base, which is a good deal of what is on screen of a far range.
    * This bounds the lean at about 55 degrees and goes flat where the slope is
    * extreme, instead of pinning a whole skirt to the limit.
    */
  float ms = 1.4 * bulk * inversesqrt(1.0 + bulk * bulk);
  // Measured from straight down the screen. A stroke laid along it runs down
  // the fall line; one laid across it runs along the ridge.
  float th = atan(ms);

  // Where the marks crowd. Patchy, so the face has passages rather than an
  // even tone, and gone by the mist line.
  float dens = fade * (0.5 + 0.95 * fbm(p * 9.0 + seed * 3.0));
  float lay1 = smoothstep(0.06, 0.42, dens);
  float lay2 = smoothstep(0.26, 0.72, dens);

  // Hemp-fibre down the fall line, axe-cut across the face. Two spacings, so
  // where both land the passage goes darker.
  vec2 nAcross = vec2(1.0, ms) * inversesqrt(1.0 + ms * ms);
  vec2 tDown = vec2(ms, -1.0) * inversesqrt(1.0 + ms * ms);
  // Spaced wide. At six pixels apart the strands were a comb, and a comb of
  // fine parallel lines down a steep flank is a drip however it is broken up;
  // at twice that they are separate strokes with paper between them.
  float hemp = strand(p, 0.0115, seed, nAcross, tDown) * lay1
    + strand(p, 0.0178, seed + 31.0, nAcross, tDown) * lay2;
  float axe = cunMark(p, 0.0098, seed + 53.0, th + 1.5708, 0.6) * lay1
    + cunMark(p, 0.0068, seed + 71.0, th + 1.5708, 0.68) * lay2;
  /*
    * The crest takes the marks that lie across it and the fall line opens up
    * below, which is the order a brush lays them - and it keeps the fall-line
    * strokes off the skyline, where a band of them standing straight up read as
    * rain. Found from depth rather than from the slope, which near a cragged
    * crest calls a flat top a cliff.
    */
  float downslope = smoothstep(0.04, 0.42, u);
  // Across the crest, and down the face below it. Two reasons to be across:
  // the top of the form, found from depth because the slope there is the crag
  // and not the mass; and a passage whose bulk is flat, where a fall-line
  // stroke stands exactly on end and a face of those is rain.
  //
  // It reaches 1 and is not capped. A cap of 0.85 was tried, to keep a summit
  // from becoming a plateau of marks all lying the same way - but the 15% it
  // let through was 15% of a LONG CONTINUOUS LINE, and a line at a seventh of
  // its weight still reads as a line while a dash at a seventh does not. That
  // was the drip hanging off every flat crest. The summit is kept varied by
  // the axe mark's own angle jitter instead, which costs nothing.
  float across = max(1.0 - downslope, 1.0 - smoothstep(0.55, 1.05, abs(ms)));
  // Bounded. Two spacings of hemp can land on the same pixel and each carries
  // its own weight, so where they pile up on a steep flank the ink ran to
  // several times full strength - a black band hugging the one shoulder where
  // the mass is steepest, and the darkest thing in the picture. A brush cannot
  // lay more than a full stroke of ink.
  float strokes = min(1.0, mix(hemp, axe, max(clamp(rock, 0.0, 1.0), across)));

  // Nearly flat, and only there to keep the paper from showing through white.
  // Tied to the marks, so a passage the brush never reached is paper and not a
  // smooth grey patch - the strokes have to be the value everywhere, not only
  // where there happen to be some.
  float wash = fade * 0.62 * (0.85 + 0.3 * fbm(p * 6.5 + seed)) * (0.35 + 0.65 * lay1);

  /*
    * The edge: broken in two or three places along each ridge, and uneven in
    * weight. Sampled on both axes, or an edge that runs down the frame never
    * breaks - along a near-vertical silhouette x barely changes, so a mask
    * taken from x alone holds one value the whole way down and the form stays
    * a cut-out.
    *
    * Taken on p and not on the stroke frame, which is the one place that
    * matters. ab turns with the mass, and it turns fastest exactly where a
    * mass meets its own base, so a mask read from it alternates between a firm
    * edge and a soft one every few pixels - and since the soft one reaches ten
    * times further, the silhouette grows a fringe of fine hairs hanging off
    * every skyline. That is the rain again, arriving by a different door.
    */
  float broken = smoothstep(0.24, 0.7, fbm(p * 6.5 + seed));
  float ridgeLine =
    exp(-dn / (1.9 * px)) * broken * (0.35 + 1.0 * noise(vec2(p.x * 21.0 + p.y * 9.0, seed * 5.0)));

  // Painted in: the brush works down from the crest.
  float laid = smoothstep(u * 0.6 - 0.05, u * 0.6 + 0.05, r * 1.35 - 0.1);
  /*
    * The silhouette itself has to break, not only the line drawn on it. Ink
    * that stops dead at the same distance the whole way along an edge is what
    * makes a mass read as cut paper, however much the crest wanders: it is the
    * fill's boundary the eye follows, not the stroke. So the boundary wanders
    * a little, and where the edge is not firm it dissolves over ten times the
    * distance instead of cutting.
    */
  float wob = (fbm(p * 8.0 + seed * 1.7) - 0.5) * fall * 0.4;
  // Inward from the boundary, never past it: a soft stretch spread either side
  // blooms into the paper and reads as a halo. An edge that is not firm simply
  // is not there, and the wash behind it ends in mist.
  float soft = px * (1.6 + 13.0 * (1.0 - broken));
  float edge = smoothstep(-px, soft, depth + wob);
  float D = dark * foot * laid * edge;
  lay(uInk, D * (0.58 * wash + 1.85 * strokes + 0.8 * ridgeLine));
}

void main() {
  float H = uRes.y;
  float aspect = uRes.x / uRes.y;
  px = uDpr / H;
  p = gl_FragCoord.xy / H;
  vec2 css = gl_FragCoord.xy / uDpr;
  vec2 W = uRes / uDpr;

  // ---- the guard: ink thins round the slide's own words and the chrome ----
  /*
   * Full strength holds for about twenty pixels OUTSIDE uBox, and the falloff
   * runs from there. uBox is sized for the widest headline the story can have,
   * and MATH 1410 at 1900x1000 reaches its right edge - so with no margin the
   * last glyph of the headline sat in the falloff rather than inside it, over
   * the mid range's strands, and the story check read 4.13 on a hair of the
   * zero's edge while 0% of the headline's area was low. Deepening the guard
   * does nothing for that pixel, because the guard is barely on there: the
   * margin is what it needs. It is still a dimming of this scene's own light in
   * a tight margin around the words, not a plate.
   */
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

  /*
   * The ranges, far to near, as one loop over uniform arrays rather than seven
   * written-out blocks. GLSL inlines every call at compile time, so fourteen
   * skyline calls meant fourteen copies of its four masses and its five-octave
   * ridged noise - the shape that cost the aurora slide a four-second block of
   * the main thread while the program compiled. One call site is one copy.
   *
   * Each range still pays only for the band of the frame it can reach, so a
   * pixel is tested against seven cheap rectangles and shaded by the two or
   * three standing over it.
   *
   * All of it is ink on paper: the blue-green was the original intent and the
   * user has overruled it by pointing at actual drawings, which carry no colour
   * at all. The pink sun and the pink seal are the only colour in the frame,
   * and a red seal is traditional.
   */
  for (int i = 0; i < 7; i++) {
    vec4 a = uRa[i];
    vec4 bb = uRb[i];
    vec4 c = uRc[i];
    if (p.y < c.y || p.y > c.z) continue;
    // c.w: positive is a right edge, negative an offset from the frame's own.
    if (c.w > 0.0 && p.x > c.w) continue;
    if (c.w < 0.0 && p.x < aspect + c.w) continue;
    float x = a.w < 0.5 ? p.x : (a.w < 1.5 ? p.x / aspect * 1.778 : p.x - aspect);
    vec4 m1 = uM[i * 4];
    vec4 m2 = uM[i * 4 + 1];
    vec4 m3 = uM[i * 4 + 2];
    vec4 m4 = uM[i * 4 + 3];
    float e0, e1;
    float t0 = skyline(x, m1, m2, m3, m4, a.x, a.y, a.z, e0);
    float t1 = skyline(x + 0.003, m1, m2, m3, m4, a.x, a.y, a.z, e1);
    // The headland stands in the water in front of the words, so it alone is
    // allowed through the guard at the bottom of the frame.
    float keepH = guard;
    if (i == 6) guard = max(guard, 1.0 - smoothstep(0.1, 0.19, p.y));
    range(t0, (t1 - t0) / 0.003, (e1 - e0) / 0.003, a.x, bb.x, bb.y, bb.z, rev(bb.w, c.x), a.y);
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
  // Dry brush skips: a stroke that ran the full width would be a ruled line.
  line *= smoothstep(0.3, 0.64, noise(vec2(sx * 2.6, row * 7.3)));
    // Flying white: the bristles skip, so the stroke is broken all along its length.
    float skip = 0.3 + 0.7 * smoothstep(0.38, 0.6, noise(vec2(p.x * 210.0, row * 7.0)));
    float on = step(0.4, h) * inStroke * line * skip;
    on *= smoothstep(0.3, 0.27, p.y) * rev(3.1, 4.0);
    lay(uInk, on * (0.05 + 0.13 * fract(h * 31.1)));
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
  /*
   * The box the ink thins inside. ctx.textBox is measured on a canvas with
   * measureText, and that runs before Archivo has loaded - so the headline is
   * measured in the fallback face and comes out short. At 1900x1000 it put the
   * right edge of MATH 1410 at 0.435 of the width when the type renders to
   * 0.61, which left the last glyph of the headline standing over the mid
   * range's strands with no guard on it at all: the story check read 4.13
   * there, and deepening the guard or widening its falloff moved it by nothing,
   * because the guard was not on that pixel to deepen.
   *
   * So the box is measured again off the real type once the font is in, the
   * way first.ts does it. lineRects reads the DOM's own rectangles, which need
   * no font to be loaded and cannot disagree with what is drawn.
   */
  const box = { ...ctx.textBox }
  const uBox = { value: new Vector4(box.left, box.top, box.right, box.bottom) }
  const remeasure = (): void => {
    const c = renderer.domElement.getBoundingClientRect()
    if (c.width <= 0 || c.height <= 0) return
    let l = Infinity
    let t = Infinity
    let r = -Infinity
    let b = -Infinity
    for (const k of lineRects()) {
      if (k === null || k.width <= 0) continue
      l = Math.min(l, (k.left - c.left) / c.width)
      t = Math.min(t, (k.top - c.top) / c.height)
      r = Math.max(r, (k.right - c.left) / c.width)
      b = Math.max(b, (k.bottom - c.top) / c.height)
    }
    // Only ever widen: a measure taken before the text is on screen finds
    // nothing, and must not shrink the box the host already worked out.
    if (!Number.isFinite(l)) return
    uBox.value.set(
      Math.min(uBox.value.x, l),
      Math.min(uBox.value.y, t),
      Math.max(uBox.value.z, r),
      Math.max(uBox.value.w, b)
    )
  }
  const setSize = (w: number, h: number): void => {
    const W = Math.max(w, 1)
    const H = Math.max(h, 1)
    aspect.value = W / H
    dpr.value = renderer.getPixelRatio()
    res.value.set(W * dpr.value, H * dpr.value)
    lift.value = Math.max(0, 76 / H - 0.076)
  }
  setSize(ctx.width, ctx.height)

  /*
   * The seven ranges' numbers, far to near, lifted out of the shader so there
   * is one `skyline` call site rather than fourteen. Masses first: a mass is a
   * centre, a crown height, a half-width and a shoulder power, and a range is
   * the highest of four of them - which is what gives one body several crests
   * and a wandering ridge instead of a cone. [99, 0, 1, 1] is no mass.
   */
  const MASSES = [
    // 1 the farthest haze
    [0.16, 0.6856, 0.3, 0.7],
    [0.66, 0.6744, 0.24, 0.75],
    [1.1, 0.6936, 0.27, 0.7],
    [1.58, 0.68, 0.26, 0.8],
    // 2 the left peaks
    [0.195, 0.742, 0.17, 1.05],
    [0.455, 0.6678, 0.13, 0.7],
    [0.035, 0.6612, 0.12, 0.8],
    [0.625, 0.6402, 0.11, 0.75],
    // 3 the middle cluster
    [0.88, 0.6686, 0.12, 1.2],
    [1.04, 0.6882, 0.11, 0.6],
    [1.22, 0.6581, 0.1, 0.75],
    [99.0, 0.0, 1.0, 1.0],
    // 4 the middle range on the left
    [0.05, 0.344, 0.19, 0.7],
    [0.33, 0.358, 0.16, 0.65],
    [0.6, 0.336, 0.15, 0.75],
    [99.0, 0.0, 1.0, 1.0],
    // 5 the middle range at the right
    [0.96, 0.386, 0.18, 0.65],
    [1.26, 0.398, 0.19, 0.6],
    [1.53, 0.414, 0.17, 0.7],
    [0.81, 0.348, 0.11, 0.8],
    // 6 the great peak
    [-0.15, 0.6059, 0.2, 0.62],
    [0.12, 0.4778, 0.22, 0.8],
    [-0.368, 0.4518, 0.12, 0.75],
    [99.0, 0.0, 1.0, 1.0],
    // 7 the ink headland
    [-0.075, 0.362, 0.17, 0.7],
    [99.0, 0.0, 1.0, 1.0],
    [99.0, 0.0, 1.0, 1.0],
    [99.0, 0.0, 1.0, 1.0]
  ]
  // base, seed, rough, how x is measured (0 frame, 1 normalised, 2 from the right edge)
  const RA = [
    [0.64, 1, 0.7, 1],
    [0.6, 4, 1.25, 0],
    [0.6, 12, 1.15, 1],
    [0.289, 14, 1.0, 1],
    [0.289, 21, 1.05, 1],
    [0.4, 7, 1.3, 2],
    [0.144, 9, 1.2, 2]
  ]
  // dark, fall (how far down before the mist takes it), rock (hemp to axe-cut), paint-in start
  const RB = [
    [0.085, 0.049, 0.2, 0.0],
    [0.2, 0.079, 0.28, 0.55],
    [0.15, 0.063, 0.25, 0.55],
    [0.17, 0.049, 0.22, 1.2],
    [0.22, 0.056, 0.25, 1.2],
    [0.26, 0.085, 0.32, 1.9],
    [0.46, 0.1, 0.36, 2.6]
  ]
  // paint-in end, then the band of the frame the range can reach: bottom, top,
  // and an x edge (positive a right edge, negative an offset from the frame's).
  const RC = [
    [0.95, 0.52, 0.78, 0],
    [1.5, 0.47, 0.78, 0.95],
    [1.5, 0.47, 0.78, 0],
    [2.15, 0.2, 0.45, 1.25],
    [2.15, 0.2, 0.52, 0],
    [2.85, 0.33, 0.72, -0.62],
    [3.45, -1, 0.45, -0.62]
  ]
  const v4 = (rows: number[][]): { value: Vector4[] } => ({
    value: rows.map((r) => new Vector4(r[0], r[1], r[2], r[3]))
  })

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
        uBox,
        uPaper: paper,
        uInk: ink,
        uPink: { value: rgb(hues.pink) },
        uM: v4(MASSES),
        uRa: v4(RA),
        uRb: v4(RB),
        uRc: v4(RC)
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

  /*
   * The program is large - the paper, the wash, the cun strokes and the lake are
   * all one fragment shader - and GLSL compiles on the first `render`, blocking
   * the main thread while it does. The aurora slide cost four seconds that way:
   * nothing drew and the footer's buttons stopped answering. Compiling here
   * takes it off the thread; until it resolves the scene draws nothing, over a
   * ground the host has already cleared to this slide's paper.
   */
  /*
   * The program is large - the paper, the wash, the cun strokes and the lake are
   * all one fragment shader - and GLSL compiles on the first render, blocking the
   * main thread while it does. The aurora slide cost four seconds that way:
   * nothing drew and the footer's buttons stopped answering.
   *
   * It has to be compiled against a render target, not against the screen. The
   * host draws every scene into one, and three.js keys a program partly on where
   * it writes: compiling with nothing bound produced five programs that the
   * first real frame then threw away and compiled again, so the block moved
   * rather than went (measured: 1,426 ms in compileAsync, then 1,337 ms in the
   * first render, 9 programs becoming 14). A 1x1 target is enough to match.
   *
   * Until it resolves the scene draws nothing, over a ground the host has
   * already cleared to this slide's paper.
   */
  let ready = false
  const done = (): void => {
    ready = true
  }
  warmUp(renderer, [[scene, camera]]).then(done, done)

  const ease = (x: number, a: number, b: number): number => {
    const c = Math.min(1, Math.max(0, (x - a) / (b - a)))
    return c * c * (3 - 2 * c)
  }
  let measured = false
  let skipped = false
  let begun: number | null = null
  let skipFrom: { s: number; p: number } | null = null
  const draw = (paintS: number, driftS: number, force: boolean): void => {
    if (!ready && !force) return
    // Until the type is on screen there is nothing to measure, and the text is
    // held back for the whole intro - so this keeps asking until it answers,
    // then stops. Three DOM rectangles a frame for a few seconds, and none
    // after.
    if (!measured) {
      const before = uBox.value.z
      remeasure()
      measured = uBox.value.z !== before
    }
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
      if (!ready) return
      // The program compiles in the background for around two seconds. The paint
      // clock starts at the first frame that can be drawn, so the painting is
      // watched rather than happening behind a blank sheet.
      begun ??= Math.max(0, t)
      const s = Math.max(0, t - begun) / 1000
      let paint = Math.min(PAINTED, s * PAINT_RATE)
      if (skipped) {
        skipFrom ??= { s, p: paint }
        const k = ease(s, skipFrom.s, skipFrom.s + SKIP_S)
        paint = Math.max(paint, skipFrom.p + (PAINTED - skipFrom.p) * k)
      }
      draw(paint, s, false)
    },
    still: () => draw(PAINTED, STILL_T, true),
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
