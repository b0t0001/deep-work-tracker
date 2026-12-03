/**
 * The course slide: a 山水 (shan shui) ink landscape, painted in as you
 * watch and then left breathing. One peak per course, as tall as its hours,
 * the top course the host mountain in front with the last light on its
 * summit; the rest recede into paler washes behind it, as distance does in
 * ink. Mist drifts between them, a cloud crosses the host's waist, a lone
 * boat crosses the empty water, and the seal goes on last.
 *
 * The nods: Fan Kuan's *Travellers among Mountains and Streams* for the
 * monumental host peak in front, and Ma Yuan's *Angler on a Wintry Lake* for
 * the boat on water left empty. Painted, never copied.
 *
 * What makes it read as ink rather than as grey shapes, all in the shader:
 * washes darkest at the contour and graded down into mist, pigment pooled at
 * every wet edge (and at the front of a wash still being laid), a capillary
 * bleed just outside the contour, layered washes with their own edges,
 * hemp-fibre texture strokes and moss dots near the ridges, and paper fibre
 * under everything. The water and sky are left as empty paper.
 *
 * Arrives by the ink transition. One draw call.
 */
import { Camera, Scene, Vector4 } from 'three'
import { courseStacks } from '@shared/wrappedScenes/course'
import { HERO_GLOW, HERO_GOLD } from '../look'
import type { SceneFactory } from '../scene'
import {
  GLSL_NOISE,
  backdrop,
  calmUniforms,
  disposeAll,
  drift,
  freeArea,
  shaderColor,
  spectrumAt
} from '../kitC'

export const transitionIn = 'ink'

const MAX_PEAKS = 6
/** The host peak's height, as a fraction of the frame, above the water. */
const TALLEST = 0.6
const WATER = 0.2
/** Painting in: the far range, the peaks far to near, texture, light, seal. */
const PAINTED = 4800
/** Where the other courses stand, beside the host peak, in frame heights. */
const BESIDE = [-0.3, 0.26, -0.6, -0.92, -1.25]

const course: SceneFactory = (ctx) => {
  const stacks = courseStacks(ctx.rows, MAX_PEAKS)
  const most = Math.max(...stacks.map((s) => s.hours), 1e-6)
  const free = freeArea(ctx.textBox)
  const pixelRatio = ctx.renderer.getPixelRatio()
  const calm = calmUniforms(ctx.width, ctx.height, ctx.textBox, pixelRatio)
  const aspect = (): number => calm.resolution.value[0] / calm.resolution.value[1]

  // Front to back: the top course nearest and darkest, then by rank, paler.
  // x is in frame heights from the left edge, so it is set again on resize.
  const peaks = Array.from({ length: MAX_PEAKS }, () => new Vector4())
  const depth = new Array<number>(MAX_PEAKS).fill(1)
  const place = (): void => {
    stacks.forEach((s, rank) => {
      const share = s.hours / most
      const d = rank === 0 ? 0 : 0.3 + (0.55 * (rank - 1)) / Math.max(1, stacks.length - 2)
      const base = WATER + 0.07 * d
      peaks[rank].set(
        free.x * aspect() + (rank === 0 ? 0 : BESIDE[rank - 1]),
        base,
        TALLEST * share,
        0.1 + 0.14 * share
      )
      depth[rank] = d
    })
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
    gold: { value: shaderColor(HERO_GOLD) },
    glow: { value: shaderColor(HERO_GLOW) },
    seal: { value: spectrumAt(ctx.palette.spectrum, 0, '#b8474a').convertLinearToSRGB() },
    boatX: { value: free.x }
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
      uniform vec3 gold;
      uniform vec3 glow;
      uniform vec3 seal;
      uniform float boatX;

      const vec3 INK = vec3(0.035, 0.036, 0.042);
      const vec3 MIST = vec3(0.62, 0.6, 0.56);
      const float WATER = ${WATER.toFixed(3)};

      // Three octaves where five would not show: every peak evaluates its ridge.
      float fbm3(vec2 p) { return 0.5 * noise(p) + 0.25 * noise(p * 2.03 + 17.0) + 0.125 * noise(p * 4.12 + 51.0) + 0.0625; }
      float rev(float a, float b) { return clamp((paint - a) / (b - a), 0.0, 1.0); }
      float line(float d, float w) { return 1.0 - smoothstep(w * 0.5, w, abs(d)); }

      // The contour of peak i at x: a tall body, two shoulders, a ragged ridge.
      float ridgeOf(vec4 P, float x, float seed) {
        float u = (x - P.x) / P.w;
        // Lopsided: a steep face on one side, stepped shoulders on the other.
        float lean = mod(seed, 2.0) * 2.0 - 1.0;
        float uu = u * (1.0 + 0.35 * lean * sign(u));
        float s = max(exp(-pow(abs(uu), 1.3) * 2.8), max(0.62 * exp(-(u - 0.85) * (u - 0.85) * 6.0), 0.48 * exp(-(u + 1.0) * (u + 1.0) * 4.5)));
        // Stacked boulders up the flanks, then a ridge broken at every scale.
        s += 0.07 * sin(u * 5.0 + seed * 2.0) * s * (1.0 - s);
        // A crown of small summits, the way the brush finishes a peak.
        s += 0.06 * max(0.0, sin(u * 11.0 + seed * 3.0)) * s * s * s;
        float j = fbm3(vec2(x * 5.0 + seed * 13.0, seed)) - 0.5;
        float k = noise(vec2(x * 2.2 + seed * 7.0, seed + 3.0)) - 0.5;
        return P.y + P.z * s + (0.09 * P.z + 0.01) * j * 2.0 + 0.12 * P.z * k * s;
      }

      // Front-to-back compositing: what is laid so far, and how much still shows through.
      vec3 acc = vec3(0.0);
      float T = 1.0;
      void over(vec3 c, float a) { acc += T * a * c; T *= 1.0 - a; }

      void main() {
        float aspect = resolution.x / resolution.y;
        vec2 p = vec2(vUv.x * aspect, vUv.y);
        float y = p.y;
        float fibre = 0.93 + 0.07 * noise(p * vec2(260.0, 90.0)) + 0.04 * noise(p * 40.0);

        // ---- the seal, pressed last, in the free corner ----
        vec2 sp = (p - vec2(aspect - 0.09, 0.075)) / 0.03;
        if (max(abs(sp.x), abs(sp.y)) < 1.0) {
          float carved = step(0.62, hash(floor((sp + 1.0) * 3.5))) * step(max(abs(sp.x), abs(sp.y)), 0.82);
          float pressed = rev(4400.0, 4650.0) * step(0.18, noise(sp * 9.0));
          over(seal * 0.85, pressed * (1.0 - carved) * 0.92);
        }

        // ---- the near bank and two pines, in front of everything ----
        float bx = p.x - (aspect - 0.22) - sway * 0.9;
        if (bx > -0.75 && y < 0.62) {
          float pr = rev(2700.0, 3700.0);
          // Pines first, since they stand in front of the bank they grow from:
          // a gnarled trunk, and tiers of needles brushed outward from it.
          for (int k = 0; k < 2; k++) {
            float fk = float(k);
            vec2 root = vec2(aspect - 0.3 + fk * 0.14 + sway * 0.9, 0.15 - fk * 0.012);
            float tall = 0.34 - fk * 0.1;
            vec2 q = p - root;
            if (abs(q.x) > 0.13 || q.y < -0.01 || q.y > tall + 0.04) continue;
            float h = clamp(q.y / tall, 0.0, 1.0);
            float lean = (0.05 * h * h + 0.006 * sin(h * 7.0 + fk)) * (fk * 2.0 - 1.0);
            float girth = 0.011 * (1.0 - 0.55 * h);
            float tx = q.x - lean;
            float bark = 0.75 + 0.25 * step(0.5, noise(vec2(tx * 400.0, q.y * 30.0)));
            float trunk = (1.0 - smoothstep(girth * 0.7, girth, abs(tx))) * step(0.0, q.y) * step(q.y, tall) * bark;
            float tiers = 0.0;
            for (int t = 0; t < 4; t++) {
              float ft = float(t);
              float side = mod(ft + fk, 2.0) * 2.0 - 1.0;
              vec2 c = vec2(lean + side * (0.025 + 0.008 * ft), tall * (0.45 + 0.165 * ft));
              vec2 e = (q - c) / vec2(0.1 - 0.016 * ft, 0.024);
              float ragged = length(e) + 0.35 * (noise(q * vec2(25.0, 60.0) + ft * 3.0) - 0.5);
              float blob = 1.0 - smoothstep(0.55, 1.0, ragged);
              // Needles: short strokes fanning out, dense at the core, dry at the rim.
              float needles = smoothstep(0.3, 0.6, noise(vec2((q.x + q.y * 0.5) * 230.0, (q.y - q.x * 0.4) * 45.0 + ft * 5.0)));
              tiers = max(tiers, blob * mix(0.95, needles, smoothstep(0.15, 0.85, length(e))));
            }
            float reach = step(q.y, tall * pr * 1.15);
            over(INK * fibre, max(trunk, tiers * 0.92) * reach);
          }
          float bank = -0.03 + 0.21 * exp(-bx * bx * 6.0) + 0.04 * (fbm(vec2(p.x * 5.0, 4.0)) - 0.5);
          float dIn = bank - y;
          float r = rev(2300.0, 3300.0);
          float front = r * 1.6 - (1.0 - clamp(dIn / 0.12, 0.0, 1.0)) * 0.6 + (noise(p * 7.0) - 0.5) * 0.4;
          float a = smoothstep(-0.002, 0.002, dIn) * smoothstep(0.0, 0.12, front);
          float dens = 0.3 + 0.62 * exp(-dIn / 0.03) + 0.35 * exp(-dIn / 0.005)
            + 0.3 * smoothstep(0.6, 0.75, noise(vec2((p.x + dIn * 0.8) * 70.0, y * 8.0)));
          over(mix(MIST, INK, clamp(dens, 0.0, 0.97)) * fibre, a);
        }

        // ---- the peaks, nearest first, each behind its own veil of mist ----
        for (int i = 0; i < ${MAX_PEAKS}; i++) {
          if (i >= count || T < 0.02) break;
          float fi = float(i);
          float d = depthOf[i];
          vec4 P = peaks[i];
          P.x += sway * (0.25 + 0.6 * (1.0 - d));
          // Mist drifting across the peak's foot, in front of it.
          float bd = (y - (P.y + 0.06 + 0.12 * P.z)) / 0.1;
          float band = exp(-bd * bd);
          float mistN = 0.5;
          if (band > 0.02) {
            mistN = fbm3(vec2(p.x * 1.1 - time * 0.000018 * (1.0 + fi * 0.35), y * 6.0 + fi * 3.1));
            over(MIST * fibre, 0.5 * band * smoothstep(0.38, 0.72, mistN) * rev(0.0, 1200.0));
          }
          if (i == 0) {
            // A cloud across the host peak's waist, drifting: the classic cut.
            float wd = (y - (P.y + 0.4 * P.z)) / 0.045;
            float wb = exp(-wd * wd) * (1.0 - smoothstep(P.w * 1.2, P.w * 3.0, abs(p.x - P.x)));
            if (wb > 0.02) {
              float wisp = smoothstep(0.42, 0.72, fbm(vec2(p.x * 2.2 - time * 0.00004, y * 10.0 + 2.0)));
              over(MIST * fibre, 0.85 * wb * wisp * rev(3000.0, 4300.0));
            }
          }
          // Past its shoulders a peak is only its foot, long gone into mist.
          if (abs(p.x - P.x) > P.w * 2.6) continue;
          float ridge = ridgeOf(P, p.x, fi + 1.0);
          float dIn = ridge - y;
          if (dIn < -0.01 || y < WATER - 0.02) continue;
          // Painted in summit first, the wash spreading down from it.
          float start = fi == 0.0 ? 1300.0 : 250.0 + (float(count) - fi) * 260.0;
          float r = rev(start, start + 1500.0);
          float v = clamp(dIn / max(P.z, 0.02), 0.0, 1.0);
          float front = r * 1.7 - v * 1.1 + (noise(p * vec2(5.0, 9.0) + fi) - 0.5) * 0.5;
          float laid = smoothstep(0.0, 0.1, front);
          float wetFront = exp(-abs(front) / 0.05) * (1.0 - r);
          // Coverage: the body, a bleed just outside it, the foot gone into mist.
          float body = smoothstep(-0.0015, 0.0015, dIn);
          float bleed = (1.0 - body) * exp(min(dIn, 0.0) / 0.0035) * 0.35 * noise(p * vec2(140.0, 60.0));
          float foot = smoothstep(P.y - 0.03, P.y + 0.06 + 0.22 * P.z, y + 0.08 * (mistN - 0.5));
          float a = (body + bleed) * foot * laid * mix(1.0, 0.82, d);
          // Density: darkest at the contour, graded down; two layered washes, each with an edge.
          float dens = 0.12 + 0.38 * (1.0 - d) + 0.5 * exp(-dIn / (0.14 * P.z + 0.012));
          for (int w = 0; w < 2; w++) {
            float fw = float(w);
            float n = noise(p * vec2(4.0 + fw * 3.0, 7.0) + fi * 5.0 + fw * 11.0);
            float edge = n - 0.42 - 0.45 * v;
            dens += 0.13 * smoothstep(0.0, 0.025, edge) + 0.16 * exp(-abs(edge) / 0.01) * (1.0 - v);
          }
          dens += 0.45 * exp(-dIn / 0.0055); // pigment pooled at the wet contour
          dens += 0.5 * wetFront;
          // Texture: hemp-fibre strokes down the slopes, moss dots along the ridge.
          float cr = rev(2600.0 + fi * 120.0, 3900.0);
          float fibreStroke = smoothstep(0.58, 0.74, noise(vec2((p.x + 0.35 * dIn) * 95.0, y * 7.0 + fi)));
          dens += 0.55 * fibreStroke * exp(-dIn / (0.25 * P.z + 0.02)) * cr;
          vec2 cell = floor(p / 0.011);
          vec2 inCell = fract(p / 0.011) - 0.5;
          float dotted = step(0.86, hash(cell + fi * 7.0)) * step(length(inCell), 0.28) * step(dIn, 0.045);
          dens += 0.7 * dotted * cr;
          // Distance is paleness: far peaks are thinner washes of the same ink.
          vec3 tone = mix(INK, MIST, 0.15 + 0.62 * d);
          vec3 c = mix(MIST, tone, clamp(dens, 0.0, 0.96));
          if (i == 0) {
            // The last light, on the host summit only.
            float light = rev(3400.0, 4600.0) * exp(-dIn / 0.01) * smoothstep(0.55, 0.95, (y - P.y) / max(P.z, 0.02));
            c = mix(c, gold * 0.95, light * 0.75);
          }
          over(c * fibre, a);
        }

        // ---- the far range, barely there ----
        float farRidge = 0.31 + 0.11 * fbm3(vec2((p.x + sway * 0.15) * 1.4, 7.0));
        float farIn = farRidge - y;
        float fa = smoothstep(-0.002, 0.002, farIn) * smoothstep(WATER, 0.33, y) * 0.5 * rev(0.0, 1400.0);
        over(mix(MIST, INK, 0.3 + 0.25 * exp(-farIn / 0.01)) * fibre, fa);

        // ---- sky and water: empty paper ----
        vec3 ground = mix(MIST, vec3(0.13, 0.13, 0.14), smoothstep(0.3, 1.0, y));
        if (count > 0) {
          vec4 H = peaks[0];
          vec2 g = (p - vec2(H.x + sway * 0.85, H.y + H.z)) * vec2(1.0, 1.3);
          ground += glow * 0.16 * exp(-dot(g, g) / 0.03) * rev(3400.0, 4600.0);
        }
        if (y < WATER) {
          ground = mix(MIST * 0.82, MIST * 0.62, smoothstep(WATER, 0.0, y));
          // A few dry-brush ripples, sparse: the water is mostly left alone.
          float ry = y * 38.0 + 0.3 * noise(vec2(p.x * 3.0, y * 20.0));
          float ripple = line(fract(ry) - 0.5, 0.1) * step(0.74, noise(vec2(p.x * 9.0 - time * 0.0002, floor(ry) * 3.7))) * step(0.45, noise(vec2(p.x * 1.3, floor(ry))));
          ground = mix(ground, INK, ripple * 0.35 * rev(3000.0, 4000.0));
          // The boat: a hull, a seated angler, a line, gliding.
          vec2 b = p - vec2(boatX * aspect - 0.5 + time * 0.0000025 + sway * 1.1, 0.13);
          float hull = step(length(b * vec2(9.0, 70.0)), 1.0) * step(b.y, 0.002);
          float angler = step(length((b - vec2(0.012, 0.012)) * vec2(1.0, 0.6)), 0.006);
          float rod = line(b.y - 0.012 - (b.x + 0.005) * 0.55, 0.0016) * step(-0.005, b.x) * step(b.x, 0.07);
          ground = mix(ground, INK, max(max(hull, angler), rod * 0.8) * rev(3600.0, 4200.0));
        }
        vec3 col = acc + T * ground * fibre;
        // Under the words, and the caption and chart just below the box, the
        // paper goes dark enough for 4.5:1 against the dimmed caption text.
        vec2 sc = gl_FragCoord.xy / resolution;
        sc.y = 1.0 - sc.y;
        vec2 out2 = max(textBox.xy - vec2(0.02) - sc, sc - textBox.zw - vec2(0.02, 0.12));
        float under = 1.0 - smoothstep(0.0, 0.14, max(out2.x, out2.y));
        col = mix(col, col * 0.28, under);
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
    time.value = still ? 0 : t
    sway.value = still ? 0 : drift(t).orbit * 0.4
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
