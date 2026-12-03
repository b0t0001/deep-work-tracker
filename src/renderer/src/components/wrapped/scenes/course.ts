/**
 * The course slide: a 山水 (shan shui) ink landscape on white paper, painted
 * in as you watch and then left breathing. Grey ink only - the user's
 * reference is white paper, white mist and ink, with no colour at all.
 *
 * One peak per course, as tall as its hours: the top course is the nearest
 * and darkest range, on the right where the text leaves room; the rest recede
 * behind it, each paler with distance. Every peak is dark only along its top
 * edge and dissolves downward into white mist, which is what puts air between
 * the layers. Below, a still lake with faint reflections and a few ripples;
 * a dark bank in the near corner with a bare, gnarled tree and a leafy one;
 * low spits with tiny figures; a boat; birds crossing in a V.
 *
 * Motion follows the ink-wash films (Shanghai Animation Film Studio, 山水情
 * 1988): slow and calm, no cuts. Ranges bloom in from a wet edge at their
 * ridges, far to near, over a couple of seconds each; mist drifts at about
 * 1% of the frame a second; birds cross in about twenty seconds; the boat
 * drifts over a minute.
 *
 * Text: the paper under the text box is kept as pale mist so dark text reads
 * on it. The module says so with `paper`, for the host to set the slide's
 * text dark.
 *
 * Arrives by the ink transition. One draw call.
 */
import { Camera, Scene, Vector4 } from 'three'
import { courseStacks } from '@shared/wrappedScenes/course'
import type { SceneFactory } from '../scene'
import { GLSL_NOISE, backdrop, calmUniforms, disposeAll, drift, freeArea } from '../kitC'

export const transitionIn = 'ink'
/** This scene is light paper: the slide's text should be dark on it. */
export const paper = true

const MAX_PEAKS = 6
/** The top course's height above the far shore, as a fraction of the frame. */
const TALLEST = 0.44
/** The far shore of the lake; the water is everything below it. */
const SHORE = 0.32
const PAINTED = 5200
/** Where the other courses stand, beside the top one, in frame heights. */
const BESIDE = [-0.42, 0.3, -0.85, -1.3, -1.75]
const MAX_SEGMENTS = 64

interface Segment {
  a: [number, number]
  b: [number, number]
  width: number
  tip: boolean
}

/** A gnarled tree as line segments: each branch kinks, forks and thins. */
function tree(
  root: [number, number],
  height: number,
  seed: number,
  levels: number,
  out: Segment[]
): void {
  let s = seed
  const rand = (): number => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
  const grow = (
    from: [number, number],
    angle: number,
    length: number,
    width: number,
    level: number
  ): void => {
    if (out.length >= MAX_SEGMENTS - 1) return
    // Kinks along each branch are what make it gnarled rather than a fork diagram.
    let at = from
    let heading = angle
    for (let k = 0; k < 2; k += 1) {
      heading += (rand() - 0.5) * 0.7
      const to: [number, number] = [
        at[0] + Math.sin(heading) * (length / 2),
        at[1] + Math.cos(heading) * (length / 2)
      ]
      out.push({ a: at, b: to, width, tip: level === levels && k === 1 })
      at = to
    }
    if (level === levels) return
    const spread = 0.45 + rand() * 0.35
    grow(at, heading - spread, length * (0.62 + rand() * 0.12), width * 0.62, level + 1)
    grow(
      at,
      heading + spread * (0.7 + rand() * 0.5),
      length * (0.58 + rand() * 0.14),
      width * 0.6,
      level + 1
    )
  }
  grow(root, (rand() - 0.5) * 0.3, height * 0.42, 0.011 * (height / 0.3), 0)
}

const course: SceneFactory = (ctx) => {
  const stacks = courseStacks(ctx.rows, MAX_PEAKS)
  const most = Math.max(...stacks.map((s) => s.hours), 1e-6)
  const free = freeArea(ctx.textBox)
  const pixelRatio = ctx.renderer.getPixelRatio()
  const calm = calmUniforms(ctx.width, ctx.height, ctx.textBox, pixelRatio)
  const aspect = (): number => calm.resolution.value[0] / calm.resolution.value[1]

  // Front to back: the top course nearest, then by rank, each further away.
  const peaks = Array.from({ length: MAX_PEAKS }, () => new Vector4())
  const depth = new Array<number>(MAX_PEAKS).fill(1)
  const segments = Array.from({ length: MAX_SEGMENTS }, () => new Vector4())
  const widths = new Array<number>(MAX_SEGMENTS).fill(0)
  const treeBox = new Vector4()
  const segmentCount = { value: 0 }
  const place = (): void => {
    const a = aspect()
    stacks.forEach((s, rank) => {
      const share = s.hours / most
      const d = rank === 0 ? 0 : 0.35 + (0.5 * (rank - 1)) / Math.max(1, stacks.length - 2)
      peaks[rank].set(
        free.x * a + (rank === 0 ? 0 : BESIDE[rank - 1]),
        SHORE + 0.01 + 0.05 * d,
        TALLEST * share,
        0.13 + 0.16 * share
      )
      depth[rank] = d
    })
    // Two trees on the near bank in the right-hand corner: one bare, one in leaf.
    const out: Segment[] = []
    tree([a - 0.2, 0.13], 0.34, 7, 3, out)
    const bare = out.length
    tree([a - 0.48, 0.07], 0.26, 31, 3, out)
    segmentCount.value = out.length
    out.forEach((g, i) => {
      segments[i].set(g.a[0], g.a[1], g.b[0], g.b[1])
      // A negative width marks a tip of the leafy tree, where foliage is dabbed on.
      widths[i] = g.tip && i >= bare ? -g.width : g.width
    })
    const xs = out.flatMap((g) => [g.a[0], g.b[0]])
    const ys = out.flatMap((g) => [g.a[1], g.b[1]])
    treeBox.set(
      Math.min(...xs) - 0.06,
      Math.min(...ys) - 0.02,
      Math.max(...xs) + 0.06,
      Math.max(...ys) + 0.05
    )
  }
  place()

  const time = { value: 0 }
  const paint = { value: 0 }
  const sway = { value: 0 }
  const uniforms = {
    ...calm,
    time,
    paint,
    sway,
    peaks: { value: peaks },
    depthOf: { value: depth },
    count: { value: stacks.length },
    segments: { value: segments },
    widths: { value: widths },
    segmentCount,
    treeBox: { value: treeBox }
  }

  const scene = new Scene()
  scene.add(
    backdrop(
      /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      ${GLSL_NOISE}
      uniform float time;
      uniform float paint;
      uniform float sway;
      uniform vec4 peaks[${MAX_PEAKS}];
      uniform float depthOf[${MAX_PEAKS}];
      uniform int count;
      uniform vec4 segments[${MAX_SEGMENTS}];
      uniform float widths[${MAX_SEGMENTS}];
      uniform int segmentCount;
      uniform vec4 treeBox;

      const vec3 PAPER = vec3(0.975, 0.971, 0.962);
      const vec3 INK = vec3(0.09, 0.09, 0.1);
      const float SHORE = ${SHORE.toFixed(3)};

      float fbm3(vec2 p) { return 0.5 * noise(p) + 0.25 * noise(p * 2.03 + 17.0) + 0.125 * noise(p * 4.12 + 51.0) + 0.0625; }
      float rev(float a, float b) { return clamp((paint - a) / (b - a), 0.0, 1.0); }
      float line(float d, float w) { return 1.0 - smoothstep(w * 0.5, w, abs(d)); }
      float segDist(vec2 p, vec2 a, vec2 b) {
        vec2 pa = p - a; vec2 ba = b - a;
        return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
      }

      // A range's top edge: a main summit, stepped shoulders, and small sharp crowns.
      float ridgeOf(vec4 P, float x, float seed) {
        float u = (x - P.x) / P.w;
        float lean = mod(seed, 2.0) * 2.0 - 1.0;
        float uu = u * (1.0 + 0.4 * lean * sign(u));
        float s = max(exp(-pow(abs(uu), 1.2) * 2.6), max(0.6 * exp(-(u - 0.9) * (u - 0.9) * 5.0), 0.5 * exp(-(u + 1.1) * (u + 1.1) * 4.0)));
        // Pointed crowns along the top, as the brush finishes a rocky range.
        float crown = max(0.0, sin(u * 7.0 + seed * 3.0));
        s += 0.16 * crown * crown * crown * s;
        float j = fbm3(vec2(x * 6.0 + seed * 13.0, seed)) - 0.5;
        float fine = noise(vec2(x * 40.0 + seed * 5.0, seed)) - 0.5;
        return P.y + P.z * s + (0.08 * P.z + 0.008) * j * 2.0 + 0.006 * fine * s;
      }

      vec3 acc = vec3(0.0);
      float T = 1.0;
      void over(vec3 c, float a) { acc += T * a * c; T *= 1.0 - a; }

      // Mist: soft white bands drifting slowly sideways, thickening and thinning.
      float mistAt(vec2 p, float level, float speed, float seed) {
        float d = (p.y - level) / 0.07;
        float band = exp(-d * d);
        if (band < 0.02) return 0.0;
        return band * smoothstep(0.3, 0.75, fbm3(vec2(p.x * 0.9 - time * speed, p.y * 5.0 + seed)));
      }

      void main() {
        float aspect = resolution.x / resolution.y;
        vec2 p = vec2(vUv.x * aspect, vUv.y);
        float y = p.y;
        float fibre = 0.96 + 0.04 * noise(p * vec2(300.0, 110.0));

        // ---- birds: a loose V crossing the sky right to left, about twenty seconds ----
        if (y > 0.62) {
          float run = mod(time * 0.00005 + 0.3, aspect + 1.2);
          vec2 lead = vec2(aspect + 0.3 - run, 0.84 + 0.02 * sin(time * 0.0003));
          float birds = 0.0;
          for (int k = 0; k < 9; k++) {
            float fk = float(k);
            float side = mod(fk, 2.0) * 2.0 - 1.0;
            float rankK = floor((fk + 1.0) / 2.0);
            vec2 at = lead + vec2(rankK * 0.035, side * rankK * 0.022 - rankK * 0.004)
              + 0.006 * vec2(sin(fk * 3.1 + time * 0.0007), cos(fk * 1.7 + time * 0.0005));
            vec2 q = (p - at) / 0.009;
            if (abs(q.x) > 1.6 || abs(q.y) > 1.6) continue;
            // A slow flap, a little over one a second, each bird out of step.
            float flap = sin(time * 0.0075 + fk * 1.3) * 0.55;
            float wings = min(segDist(q, vec2(0.0), vec2(-1.0, 0.45 + flap)), segDist(q, vec2(0.0), vec2(1.0, 0.45 + flap)));
            birds = max(birds, 1.0 - smoothstep(0.12, 0.22, wings));
          }
          over(INK * 1.4, birds * 0.85 * rev(3800.0, 5200.0));
        }

        // ---- the near bank, its trees: the darkest ink in the picture ----
        float bx = p.x - (aspect - 0.32) - sway;
        if (bx > -0.95 && y < 0.5) {
          if (p.x > treeBox.x && p.x < treeBox.z && y > treeBox.y && y < treeBox.w) {
            float tr = rev(2800.0, 4200.0);
            float ink = 0.0;
            vec2 wob = vec2(0.003 * (noise(vec2(y * 40.0, 1.0)) - 0.5), 0.0);
            for (int i = 0; i < ${MAX_SEGMENTS}; i++) {
              if (i >= segmentCount) break;
              vec4 s = segments[i];
              float w = widths[i];
              vec2 a = s.xy; vec2 b = s.zw;
              // Grown root to tip: a branch appears once the brush reaches its height.
              float grown = step(a.y, treeBox.y + 0.02 + (treeBox.w - treeBox.y) * tr * 1.1) * step(0.001, tr);
              float d = segDist(p + wob, a, b);
              float stroke = 1.0 - smoothstep(abs(w) * 0.45, abs(w) * 0.5 + 0.0015, d);
              ink = max(ink, stroke * grown * (0.85 + 0.15 * noise(p * 300.0)));
              if (w < 0.0) {
                // Leaves: dabs of ink in a cloud round the tip, dense in, dry out.
                vec2 e = (p - b) / vec2(0.05, 0.032);
                float r = length(e) + 0.4 * (noise(p * 60.0 + float(i)) - 0.5);
                float dabs = mix(0.55, 1.0, step(0.45, noise(p * vec2(220.0, 260.0)))) * (1.0 - smoothstep(0.5, 1.0, r));
                ink = max(ink, dabs * 0.85 * grown);
              }
            }
            over(INK * fibre, ink);
          }
          // The bank: a dark rocky edge, its face in broken strokes.
          float bank = -0.05 + 0.22 * exp(-bx * bx * 4.0) + 0.035 * (fbm3(vec2(p.x * 7.0, 4.0)) - 0.5);
          float dIn = bank - y;
          float r = rev(2400.0, 3600.0);
          float front = r * 1.6 - (1.0 - clamp(dIn / 0.1, 0.0, 1.0)) * 0.6 + (noise(p * 7.0) - 0.5) * 0.4;
          float a = smoothstep(-0.002, 0.002, dIn) * smoothstep(0.0, 0.12, front);
          float dens = 0.9 * exp(-dIn / 0.008) + 0.6 * exp(-dIn / 0.07) + 0.45 * smoothstep(0.55, 0.72, noise(vec2((p.x + dIn) * 60.0, y * 7.0))) * exp(-dIn / 0.1);
          over(mix(PAPER, INK, clamp(dens, 0.0, 0.95)) * fibre, a);
        }

        // ---- low spits far across the water, with tiny figures ----
        if (y > SHORE - 0.03 && y < SHORE + 0.03) {
          float ir = rev(2000.0, 3200.0);
          for (int k = 0; k < 3; k++) {
            float fk = float(k);
            float cx = aspect * (0.18 + 0.27 * fk) + sway * 0.6;
            float u = (p.x - cx) / (0.09 + 0.04 * fk);
            float top = SHORE + 0.012 * exp(-u * u * 3.0) * (1.0 + noise(vec2(p.x * 30.0, fk)));
            float spit = step(SHORE - 0.002, y) * step(y, top) * step(abs(u), 1.4);
            float figures = step(0.93, hash(vec2(floor(p.x * 260.0), fk))) * step(top, y) * step(y, top + 0.012) * step(abs(u), 0.6);
            over(mix(PAPER, INK, 0.55 + 0.1 * fk) * fibre, max(spit, figures) * ir * 0.9);
          }
        }

        // ---- the ranges, nearest first, each behind its own drifting mist ----
        for (int i = 0; i < ${MAX_PEAKS}; i++) {
          if (i >= count || T < 0.02) break;
          float fi = float(i);
          float d = depthOf[i];
          vec4 P = peaks[i];
          P.x += sway * (0.3 + 0.7 * (1.0 - d));
          over(PAPER, 0.7 * mistAt(p, P.y + 0.3 * P.z, 0.00003 * (1.0 + fi * 0.3), fi * 3.1) * rev(0.0, 1500.0));
          if (abs(p.x - P.x) > P.w * 2.8 || y < SHORE - 0.01) continue;
          float ridge = ridgeOf(P, p.x, fi + 1.0);
          float dIn = ridge - y;
          if (dIn < -0.006) continue;
          // Bloomed in from the ridge downward, far ranges first.
          float start = 300.0 + (float(count) - 1.0 - fi) * 450.0;
          float r = rev(start, start + 1800.0);
          float v = clamp(dIn / max(P.z, 0.02), 0.0, 1.0);
          float front = r * 1.6 - v * 1.2 + (noise(p * vec2(5.0, 9.0) + fi) - 0.5) * 0.4;
          float laid = smoothstep(0.0, 0.12, front);
          float wetFront = exp(-abs(front) / 0.05) * (1.0 - r);
          // Ink at the top edge, a wash just under it, then mist all the way down.
          float body = smoothstep(-0.0015, 0.0015, dIn);
          float bleed = (1.0 - body) * exp(min(dIn, 0.0) / 0.0025) * 0.3 * noise(p * vec2(160.0, 70.0));
          float fade = exp(-dIn / (0.16 * P.z + 0.015));
          float dens = 0.75 * exp(-dIn / 0.004) + 0.55 * fade;
          // Texture strokes down the slopes, strongest just under the ridge.
          float strokes = smoothstep(0.55, 0.75, noise(vec2((p.x + 0.4 * dIn) * 70.0, y * 6.0 + fi)));
          dens += 0.5 * strokes * fade * rev(start + 900.0, start + 2600.0);
          // An inner ridge line, the next fold down, fainter.
          float fold = ridgeOf(P + vec4(0.25 * P.w, -0.22 * P.z, -0.3 * P.z, -0.25 * P.w), p.x, fi + 9.0);
          dens += 0.3 * exp(-abs(fold - y) / 0.003) * step(y, fold + 0.003) * exp(-dIn / (0.4 * P.z + 0.02));
          dens += 0.4 * wetFront;
          // Distance is paleness.
          vec3 tone = mix(INK, PAPER, 0.08 + 0.6 * d);
          vec3 c = mix(PAPER, tone, clamp(dens, 0.0, 0.95));
          // The foot is white mist by the time it reaches the water.
          c = mix(PAPER, c, smoothstep(SHORE, SHORE + 0.06 + 0.15 * P.z, y + 0.03 * (noise(p * vec2(3.0, 1.0) + time * 0.00002) - 0.5)));
          over(c * fibre, (body + bleed) * laid);
        }

        // ---- far ranges, barely there, across the whole width ----
        for (int k = 0; k < 2; k++) {
          float fk = float(k);
          float ridge = SHORE + 0.08 + 0.06 * fk + (0.1 + 0.05 * fk) * fbm3(vec2((p.x + sway * (0.1 - 0.05 * fk)) * (1.3 - 0.4 * fk) + fk * 9.0, 7.0 + fk));
          float dIn = ridge - y;
          if (dIn < -0.004 || y < SHORE) continue;
          float dens = (0.25 - 0.1 * fk) * (0.8 * exp(-dIn / 0.004) + 0.7 * exp(-dIn / 0.05));
          over(mix(PAPER, INK, dens) * fibre, smoothstep(-0.0015, 0.0015, dIn) * rev(0.0, 1600.0));
        }

        // ---- sky and lake: paper, mist, reflections ----
        vec3 ground = mix(PAPER, PAPER * 0.93, smoothstep(0.55, 1.0, y));
        // Soft cloud masses high in the sky, drifting about 1% of the width a second:
        // white bodies lifted off the greyer top, with a faint grey wash at their edges.
        float band = smoothstep(0.58, 0.7, y) * smoothstep(1.02, 0.86, y);
        if (band > 0.0) {
          float billow = fbm3(vec2(p.x * 1.5 - time * 0.00002, y * 4.5 + 3.0));
          float cloud = smoothstep(0.48, 0.66, billow) * band * rev(400.0, 2600.0);
          ground = mix(ground, PAPER, cloud);
          ground = mix(ground, INK, 0.1 * cloud * (1.0 - cloud) * 4.0);
        }
        if (y < SHORE) {
          float depthW = (SHORE - y) / SHORE;
          ground = mix(PAPER * 0.98, PAPER * 0.9, depthW);
          // Faint horizontal reflections: the shore's grey drawn down in long streaks.
          float streak = noise(vec2(p.x * 1.6 + time * 0.000006, y * 140.0)) * exp(-depthW * 3.0);
          ground = mix(ground, INK, 0.12 * smoothstep(0.45, 0.9, streak));
          // A few ripple lines, sliding slowly.
          float ry = y * 30.0 + 0.3 * noise(vec2(p.x * 3.0, y * 20.0));
          float ripple = line(fract(ry) - 0.5, 0.05) * step(0.76, noise(vec2(p.x * 7.0 - time * 0.00015, floor(ry) * 3.7))) * step(0.5, noise(vec2(p.x * 1.1, floor(ry))));
          ground = mix(ground, INK, ripple * 0.16 * rev(3200.0, 4400.0));
          // The boat, a figure poling it, drifting back and forth over a minute or two.
          vec2 b = p - vec2(aspect * (0.62 + 0.04 * sin(time * 0.00004)) + sway, 0.2);
          if (abs(b.x) < 0.06 && abs(b.y) < 0.05) {
            float hull = step(length(b * vec2(11.0, 90.0)), 1.0) * step(b.y, 0.002);
            float figure = step(length((b - vec2(0.006, 0.014)) * vec2(1.6, 0.45)), 0.009);
            float pole = line(b.x - 0.012 + (b.y - 0.01) * 0.35, 0.0016) * step(-0.012, b.y) * step(b.y, 0.04);
            float shadow = step(abs(b.x), 0.04) * step(-0.012, b.y) * step(b.y, -0.002) * 0.25 * noise(vec2(p.x * 40.0, y * 300.0));
            ground = mix(ground, INK, max(max(hull, figure), max(pole * 0.8, shadow)) * rev(3600.0, 4400.0));
          }
        }
        vec3 col = acc + T * ground * fibre;
        // Under the words the mist thickens to near-white, so dark text reads.
        vec2 sc = gl_FragCoord.xy / resolution;
        sc.y = 1.0 - sc.y;
        vec2 out2 = max(textBox.xy - vec2(0.02) - sc, sc - textBox.zw - vec2(0.02, 0.12));
        float under = 1.0 - smoothstep(0.0, 0.14, max(out2.x, out2.y));
        col = mix(col, PAPER * fibre, 0.55 * under);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
      uniforms
    )
  )
  const camera = new Camera()

  let skipped = 0
  const draw = (t: number, still: boolean): void => {
    paint.value = Math.max(t, skipped)
    // A still holds a fixed moment, chosen with the birds in the sky.
    time.value = still ? 14000 : t
    sway.value = still ? 0 : drift(t).orbit * 0.3
    ctx.renderer.render(scene, camera)
  }

  return {
    introMs: 0,
    frame: (t) => draw(t, false),
    still: () => draw(PAINTED, true),
    skipIntro: () => {
      skipped = PAINTED
    },
    resize: (width, height) => {
      calm.resolution.value = [width * pixelRatio, height * pixelRatio]
      place()
    },
    dispose: () => disposeAll(scene)
  }
}

export default course
