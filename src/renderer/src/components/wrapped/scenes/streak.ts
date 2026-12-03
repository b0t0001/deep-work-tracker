/**
 * The streak as shadow art, after the *Bad Apple!!* video: pure black and
 * white, one silhouette per day of the streak, each melting fluidly into the
 * next. Dancers on alternate days, a cycle of objects between (an hourglass,
 * an apple, a moon, a bird, a tree, a bulb, a flame, a star, a heart,
 * mountains), and every fifth day a full moon behind with the figure in its
 * shadow, inverted. Each silhouette is as large as that day's hours allow; a
 * tally above fills in one mark per day. The last day comes to rest in gold,
 * the one colour in the scene.
 *
 * All signed distance fields in one fragment shader: the morph blends two
 * distance fields, which is what makes it flow rather than cross-fade. The
 * field stays black, so the slide's text holds.
 *
 * Draw calls: 1.
 */
import { Mesh, PlaneGeometry, ShaderMaterial, Vector2 } from 'three'
import { longestStreak } from '@shared/wrappedScenes/streak'
import { DRIFT, HERO_GOLD } from '../look'
import type { SceneFactory } from '../scene'
import { disposeAll, lin, smooth, stage } from '../kitB'

const MAX_DAYS = 400
/** The whole run plays in about this long, however many days it has. */
const RUN_MS = 11000
const LEAD_MS = 300
const OBJECTS = 10

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const FRAG = /* glsl */ `
uniform vec2 uRes;
uniform vec2 uAim;
uniform float uMix;
uniform float uShapeA;
uniform float uShapeB;
uniform float uSizeA;
uniform float uSizeB;
uniform float uMoonA;
uniform float uMoonB;
uniform float uPA[10];
uniform float uPB[10];
uniform float uDays;
uniform float uDone;
uniform float uGold;
uniform float uBob;
uniform vec3 uHero;
varying vec2 vUv;

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float circle(vec2 p, float r) { return length(p) - r; }
float box(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
float seg(vec2 p, vec2 a, vec2 b, float r) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}
float tri(vec2 p, vec2 p0, vec2 p1, vec2 p2) {
  vec2 e0 = p1 - p0, e1 = p2 - p1, e2 = p0 - p2;
  vec2 v0 = p - p0, v1 = p - p1, v2 = p - p2;
  vec2 q0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0);
  vec2 q1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0);
  vec2 q2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
  float s = sign(e0.x * e2.y - e0.y * e2.x);
  vec2 d = min(min(vec2(dot(q0, q0), s * (v0.x * e0.y - v0.y * e0.x)),
                   vec2(dot(q1, q1), s * (v1.x * e1.y - v1.y * e1.x))),
                   vec2(dot(q2, q2), s * (v2.x * e2.y - v2.y * e2.x)));
  return -sqrt(d.x) * sign(d.y);
}
float star(vec2 p, float r, float rf) {
  const vec2 k1 = vec2(0.809016994375, -0.587785252292);
  const vec2 k2 = vec2(-0.809016994375, -0.587785252292);
  p.x = abs(p.x);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= r;
  vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}
float heart(vec2 p) {
  p.x = abs(p.x);
  if (p.y + p.x > 1.0) return length(p - vec2(0.25, 0.75)) - 0.35355;
  vec2 a = p - vec2(0.0, 1.0);
  vec2 b = p - 0.5 * max(p.x + p.y, 0.0);
  return sqrt(min(dot(a, a), dot(b, b))) * sign(p.x - p.y);
}
vec2 dir(float a) { return vec2(sin(a), -cos(a)); }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

// A figure in a skirt: P = lean, (upper, lower) for each arm and leg, hair.
float dancer(vec2 p, float P[10]) {
  vec2 hip = vec2(0.0, -0.02);
  p = rot(P[0]) * (p - hip) + hip;
  vec2 sh = vec2(0.0, 0.38);
  float d = circle(p - vec2(0.0, 0.58), 0.12);
  d = smin(d, seg(p, vec2(0.0, 0.46), hip + vec2(0.0, 0.06), 0.085), 0.05);
  d = smin(d, seg(p, vec2(0.0, 0.62), vec2(0.0, 0.62) + 0.34 * dir(P[9]), 0.06), 0.06);
  d = smin(d, tri(p, hip + vec2(0.0, 0.12), vec2(-0.27, -0.24), vec2(0.27, -0.24)), 0.04);
  vec2 e = sh + 0.25 * dir(P[1]);
  d = smin(d, seg(p, sh, e, 0.045), 0.03);
  d = smin(d, seg(p, e, e + 0.23 * dir(P[1] + P[2]), 0.04), 0.02);
  e = sh + 0.25 * dir(P[3]);
  d = smin(d, seg(p, sh, e, 0.045), 0.03);
  d = smin(d, seg(p, e, e + 0.23 * dir(P[3] + P[4]), 0.04), 0.02);
  vec2 k = hip + 0.3 * dir(P[5]);
  d = smin(d, seg(p, hip, k, 0.055), 0.03);
  d = smin(d, seg(p, k, k + 0.32 * dir(P[5] + P[6]), 0.045), 0.02);
  k = hip + 0.3 * dir(P[7]);
  d = smin(d, seg(p, hip, k, 0.055), 0.03);
  d = smin(d, seg(p, k, k + 0.32 * dir(P[7] + P[8]), 0.045), 0.02);
  return d;
}

float object(vec2 p, float id) {
  if (id < 0.5) { // hourglass
    float d = min(tri(p, vec2(-0.38, 0.62), vec2(0.38, 0.62), vec2(0.0, 0.0)),
                  tri(p, vec2(-0.38, -0.62), vec2(0.0, 0.0), vec2(0.38, -0.62)));
    d = smin(d, circle(p, 0.05), 0.05);
    return min(d, min(box(p - vec2(0.0, 0.68), vec2(0.5, 0.05)), box(p + vec2(0.0, 0.68), vec2(0.5, 0.05))));
  }
  if (id < 1.5) { // apple, bitten
    float d = smin(circle(p - vec2(-0.16, -0.05), 0.42), circle(p - vec2(0.16, -0.05), 0.42), 0.1);
    d = max(d, -circle(p - vec2(0.6, 0.05), 0.2));
    d = min(d, seg(p, vec2(0.0, 0.3), vec2(0.05, 0.58), 0.035));
    return min(d, seg(p, vec2(0.08, 0.5), vec2(0.3, 0.6), 0.06));
  }
  if (id < 2.5) return max(circle(p, 0.62), -circle(p - vec2(0.28, 0.16), 0.52)); // crescent
  if (id < 3.5) { // bird
    float d = seg(p, vec2(-0.7, 0.25), vec2(-0.2, 0.02), 0.06);
    d = smin(d, seg(p, vec2(-0.2, 0.02), vec2(0.0, -0.1), 0.08), 0.06);
    d = smin(d, seg(p, vec2(0.0, -0.1), vec2(0.2, 0.02), 0.08), 0.06);
    return smin(d, seg(p, vec2(0.2, 0.02), vec2(0.7, 0.3), 0.06), 0.06);
  }
  if (id < 4.5) { // tree
    float d = tri(p, vec2(-0.5, -0.2), vec2(0.5, -0.2), vec2(0.0, 0.35));
    d = min(d, tri(p, vec2(-0.4, 0.1), vec2(0.4, 0.1), vec2(0.0, 0.7)));
    return min(d, box(p - vec2(0.0, -0.4), vec2(0.07, 0.22)));
  }
  if (id < 5.5) { // bulb
    float d = smin(circle(p - vec2(0.0, 0.15), 0.42), box(p - vec2(0.0, -0.3), vec2(0.17, 0.14)), 0.12);
    return min(d, box(p - vec2(0.0, -0.52), vec2(0.13, 0.06)));
  }
  if (id < 6.5) // flame
    return smin(circle(p - vec2(0.0, -0.22), 0.36), tri(p, vec2(-0.3, -0.12), vec2(0.3, -0.12), vec2(0.05, 0.75)), 0.18);
  if (id < 7.5) return star(p, 0.68, 0.45);
  if (id < 8.5) return heart(p * 1.25 + vec2(0.0, 0.62)) / 1.25;
  float d = tri(p, vec2(-0.75, -0.45), vec2(0.35, -0.45), vec2(-0.2, 0.55)); // mountains
  return min(d, tri(p, vec2(-0.1, -0.45), vec2(0.8, -0.45), vec2(0.35, 0.25)));
}

float shape(vec2 p, float id, float P[10]) {
  return id < 0.0 ? dancer(p, P) : object(p, id);
}

void main() {
  vec2 px = vUv * uRes;
  float unit = uRes.y * 0.4;
  vec2 c = uAim * uRes + vec2(0.0, uBob * uRes.y);
  vec2 p = (px - c) / unit;
  // The two days' silhouettes, each at its own size, blended as fields.
  float a = shape(p / uSizeA, uShapeA, uPA) * uSizeA;
  float b = shape(p / uSizeB, uShapeB, uPB) * uSizeB;
  float d = mix(a, b, uMix);
  float aa = fwidth(d) * 1.2;
  float fig = 1.0 - smoothstep(-aa, aa, d);
  // The moon behind, with the figure in its shadow.
  float moonR = mix(uMoonA, uMoonB, uMix) * 1.05;
  float ma = fwidth(p.x) * 1.2;
  float moon = moonR > 0.01 ? 1.0 - smoothstep(-ma, ma, circle(p, moonR)) : 0.0;
  float white = mix(fig, 1.0 - fig, moon);
  // The tally above: one mark per day of the streak, lit as the day goes by.
  vec2 t = (px - vec2(c.x, c.y + unit * 1.12)) / unit;
  float span = min(2.2, uDays * 0.12);
  float x = (t.x + span / 2.0) / span * uDays;
  float idx = floor(x);
  float mark = step(0.0, x) * step(x, uDays) * step(abs(t.y), 0.035)
    * step(0.18, fract(x)) * step(fract(x), 0.82 + step(60.0, uDays) * 0.18);
  float lit = step(idx, uDone);
  vec3 col = vec3(white);
  col = mix(col, uHero, fig * (1.0 - moon) * uGold);
  col += vec3(mark * mix(0.16, 1.0, lit));
  gl_FragColor = vec4(min(col, vec3(1.0)) * 0.96, 1.0);
  #include <colorspace_fragment>
}
`

function rng(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

const scene: SceneFactory = (ctx) => {
  const st = stage(ctx)
  const streak = longestStreak(ctx.rows)
  const days = (streak?.days ?? [{ date: '', hours: 1 }]).slice(0, MAX_DAYS)
  const N = days.length
  const most = days.reduce((m, d) => Math.max(m, d.hours), 0.001)
  const slot = Math.min(520, Math.max(90, RUN_MS / N))
  const rand = rng(23)

  // Day i: a dancer in a fresh pose on even days, an object on odd ones; a
  // moon behind every fifth; as large as its hours.
  const looks = days.map((d, i) => {
    const pose = [
      (rand() - 0.5) * 0.6,
      (rand() - 0.5) * 5.2,
      (rand() - 0.5) * 2.4,
      (rand() - 0.5) * 5.2,
      (rand() - 0.5) * 2.4,
      (rand() - 0.5) * 1.8,
      rand() * 1.4,
      (rand() - 0.5) * 1.8,
      -rand() * 1.4,
      Math.PI * (0.55 + rand() * 0.35) * (rand() < 0.5 ? 1 : -1)
    ]
    // The last day is a dancer with both arms up, whatever its turn would be.
    if (i === days.length - 1 && i > 0)
      return {
        shape: -1,
        size: 1,
        moon: 0,
        pose: [0, 2.6, 0.3, -2.6, -0.3, -0.3, 0.2, 0.3, -0.2, 0.6]
      }
    return {
      shape: i % 2 === 0 ? -1 : ((i - 1) / 2) % OBJECTS,
      size: 0.62 + 0.38 * Math.sqrt(d.hours / most),
      moon: i % 5 === 4 ? 0.95 : 0,
      pose
    }
  })

  const u = {
    uRes: { value: new Vector2(ctx.width, ctx.height) },
    uAim: { value: new Vector2(st.aim.x, 1 - st.aim.y) },
    uMix: { value: 0 },
    uShapeA: { value: 0 },
    uShapeB: { value: 0 },
    uSizeA: { value: 1 },
    uSizeB: { value: 1 },
    uMoonA: { value: 0 },
    uMoonB: { value: 0 },
    uPA: { value: looks[0].pose },
    uPB: { value: looks[0].pose },
    uDays: { value: N },
    uDone: { value: -1 },
    uGold: { value: 0 },
    uBob: { value: 0 },
    uHero: { value: lin(HERO_GOLD) }
  }
  const quad = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: u,
      depthTest: false,
      depthWrite: false
    })
  )
  quad.frustumCulled = false
  st.scene.add(quad)

  const end = LEAD_MS + (N - 1) * slot
  function pose(t: number): void {
    const f = Math.min(N - 1, Math.max(0, (t - LEAD_MS) / slot))
    const i = Math.floor(f)
    const j = Math.min(N - 1, i + 1)
    // Hold each day, then melt into the next.
    const m = smooth((f - i - 0.35) / 0.65)
    const A = looks[i]
    const B = looks[j]
    u.uShapeA.value = A.shape
    u.uShapeB.value = B.shape
    u.uSizeA.value = A.size
    u.uSizeB.value = B.size
    u.uMoonA.value = A.moon
    u.uMoonB.value = B.moon
    u.uPA.value = A.pose
    u.uPB.value = B.pose
    u.uMix.value = i === j ? 0 : m
    u.uDone.value = t < LEAD_MS ? -1 : Math.round(f)
    u.uGold.value = smooth((t - end) / 600)
    u.uBob.value = DRIFT.bob * Math.sin(t / 1600)
  }

  return {
    introMs: 0,
    frame(t) {
      pose(t)
      ctx.renderer.render(st.scene, st.camera)
    },
    still() {
      pose(end + 2000)
      u.uBob.value = 0
      ctx.renderer.render(st.scene, st.camera)
    },
    skipIntro() {
      // No intro to skip: the run starts on the first frame.
    },
    resize(width, height) {
      st.resize(width, height)
      u.uRes.value.set(width, height)
    },
    dispose() {
      disposeAll(st.scene)
    }
  }
}

export default scene
