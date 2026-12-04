/**
 * The ink-wash transition. A wave of black ink rears up from the left and
 * crashes across the outgoing slide, its crest thrown forward and clawed
 * with foam; the scene ahead of it darkens as if ink were soaking into it.
 * Then the ink drains away onto rice paper, and one dry brush stroke sweeps
 * back across the paper, leaving the next slide behind it.
 *
 * The nod is Hokusai's *The Great Wave off Kanagawa*: the overhanging crest
 * and its finger-like spray, in sumi ink rather than Prussian blue.
 *
 * One full-frame draw. Reduced motion is a cut, which the host does.
 */
import { Camera, Scene, Vector2, type Texture } from 'three'
import type { TransitionFactory } from '../scene'
import { GLSL_NOISE, backdrop, disposeAll } from '../kitC'

const ink: TransitionFactory = (ctx) => {
  const scene = new Scene()
  const camera = new Camera()
  const pixelRatio = ctx.renderer.getPixelRatio()
  const uniforms = {
    from: { value: null as Texture | null },
    to: { value: null as Texture | null },
    progress: { value: 0 },
    resolution: { value: new Vector2(ctx.width * pixelRatio, ctx.height * pixelRatio) },
    // The noise helpers read these; nothing here is calmed, so the box is empty.
    textBox: { value: [0, 0, 0, 0] }
  }
  const quad = backdrop(
    /* glsl */ `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D from;
    uniform sampler2D to;
    uniform float progress;
    ${GLSL_NOISE}
    float ease(float a, float b, float x) { return smoothstep(a, b, x); }
    void main() {
      vec2 uv = vUv;
      float aspect = resolution.x / resolution.y;
      vec3 a = texture2D(from, uv).rgb;
      vec3 b = texture2D(to, uv).rgb;
      if (progress <= 0.0) { gl_FragColor = vec4(a, 1.0); return; }
      if (progress >= 1.0) { gl_FragColor = vec4(b, 1.0); return; }
      // The spill and the soak take SPILL of the move; the drain and the brush
      // stroke share the rest. SPILL of a 2500 ms move is 1600 ms against the
      // 900 ms they had in an 1800 ms one, and 1 - SPILL is 900 ms either way -
      // so the ink spreads slower and nothing else changed pace. The user,
      // 12/04/2026: *"the ink should spill a little slower on the page"*; the
      // spreading is the part worth seeing, and slowing it all made it drag.
      const float SPILL = 0.64;
      float t = progress < SPILL
        ? progress * (0.5 / SPILL)
        : 0.5 + (progress - SPILL) * (0.5 / (1.0 - SPILL));
      vec3 sumi = vec3(0.025, 0.027, 0.032);
      vec3 paper = vec3(0.80, 0.77, 0.70) * (0.92 + 0.1 * fbm(uv * vec2(aspect, 1.0) * 40.0));

      // ---- the wave: x of its face at this height ----
      float pa = ease(0.0, 0.5, t);
      float front = mix(-0.45, 1.65, pa);
      float y = uv.y;
      float crest = 0.6 + 0.05 * sin(t * 6.0);
      float lead = front
        + 0.2 * exp(-pow((y - crest) / 0.17, 2.0))          // the crest thrown forward
        - 0.28 * smoothstep(crest + 0.08, 1.0, y)            // hollow above it, the curl
        + 0.035 * fbm(vec2(y * 9.0, t * 4.0));         // a ragged face
      // Foam claws reaching out of the crest.
      float claws = pow(abs(sin(y * 70.0 + fbm(vec2(y * 5.0, 1.0)) * 6.0)), 5.0)
        * exp(-pow((y - crest) / 0.1, 2.0)) * 0.06;
      float behind = lead + claws - uv.x;
      float inWave = step(0.0, behind);
      // Inside: a wash that is never flat, with the swell's lines drawn in it.
      vec3 wave = sumi + vec3(0.07) * fbm(vec2(uv.x * aspect * 3.0 - t * 2.0, y * 5.0));
      float swell = smoothstep(0.75, 1.0, sin(behind * 90.0 + fbm(uv * 8.0) * 5.0));
      wave = mix(wave, paper * 0.35, swell * exp(-behind * 7.0) * 0.6);
      // The foam rim: a white edge broken into spray.
      float rim = (1.0 - smoothstep(0.0, 0.012 + claws * 0.4, behind)) * step(0.45, noise(uv * vec2(30.0, 90.0)));
      wave = mix(wave, paper, rim * inWave);
      // Ahead of it, the outgoing scene darkens as ink soaks through.
      float soak = (1.0 - smoothstep(0.0, 0.25, -behind)) * smoothstep(0.0, 0.08, t)
        * (0.6 + 0.4 * fbm(uv * 12.0 + t));
      vec3 c = mix(a, mix(a * 0.25, sumi, 0.5), soak * 0.8);
      c = mix(c, wave, inWave);

      // ---- the ink drains onto rice paper, pulling back to the left ----
      float pb = (t - 0.5) / 0.24;
      float n = fbm(uv * vec2(aspect, 1.0) * 3.0);
      float drained = smoothstep(n - 0.12, n + 0.12, pb * 1.5 - 0.35 + (uv.x - 0.5) * 0.5);
      // A tide line where the wash dried.
      float tide = (1.0 - smoothstep(0.0, 0.05, abs(drained - 0.5))) * step(0.0, pb) * (1.0 - step(1.2, pb));
      c = mix(c, paper, drained * step(0.5, t));
      c = mix(c, sumi, tide * 0.35);

      // ---- one dry brush stroke back across, leaving the next slide ----
      float pc = ease(0.62, 1.0, t);
      float brush = mix(1.35, -0.4, pc);
      float bristle = 0.12 * noise(vec2(y * 55.0, 3.0)) + 0.05 * noise(vec2(y * 160.0, 9.0));
      float past = uv.x - (brush + bristle);
      float shown = step(0.0, past);
      // The loaded edge of the brush: ink thinning to dry streaks.
      float load = (1.0 - smoothstep(0.0, 0.06, past)) * shown * step(0.35, noise(vec2(y * 120.0, uv.x * 4.0)));
      vec3 revealed = mix(b, b * paper * 1.1, (1.0 - smoothstep(0.0, 0.2, past)) * 0.5);
      c = mix(c, revealed, shown);
      c = mix(c, sumi, load * 0.85);
      gl_FragColor = vec4(c, 1.0);
    }
  `,
    uniforms
  )
  scene.add(quad)

  return {
    durationMs: 2500,
    frame: (progress, from, to) => {
      uniforms.progress.value = progress
      uniforms.from.value = from
      uniforms.to.value = to
      ctx.renderer.render(scene, camera)
    },
    resize: (width, height) => {
      uniforms.resolution.value.set(width * pixelRatio, height * pixelRatio)
    },
    // The textures are the host's; only the quad is ours.
    dispose: () => {
      uniforms.from.value = null
      uniforms.to.value = null
      disposeAll(scene)
    }
  }
}

export default ink
