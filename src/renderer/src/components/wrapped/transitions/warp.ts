/**
 * `warp`: the default move between slides, and so the most-seen piece of the
 * story. It is the house camera accelerating: it punches forward into the
 * outgoing scene, which smears past in motion blur and drains to grey, the
 * frame fills with white speed streaks round one hot light dead ahead, the
 * picture tears into scan-line glitch at the top of the speed, and the camera
 * brakes into the incoming scene.
 *
 * Direction B (12/03/2026): Rui Huang's look - near-monochrome, one hot light,
 * a fast camera, streaks and glitch. It replaced a spectrum-coloured Stargate
 * corridor the user called corny, so nothing here takes the spectrum: the only
 * colour is the scenes' own, and the light's warmth.
 *
 * The flight heads for the point the scenes frame their subject on (the
 * centre of the space the text leaves), so the camera flies at the thing the
 * slide was about and arrives at the next one's. The streaks and the light
 * dim under the text box, which stays up through the move.
 *
 * A pure function of `progress`: Back plays the same move with progress
 * running 1 to 0, which is the flight in reverse.
 *
 * One full-screen quad, one draw call, no allocation per frame.
 */
import {
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector4
} from 'three'
import type { Texture } from 'three'
import { freeCentre } from '../houseCamera'
import type { TransitionFactory } from '../scene'

const VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const FRAG = `
uniform sampler2D uFrom;
uniform sampler2D uTo;
uniform float uP;
uniform vec2 uAspect;
uniform vec2 uCentre;
uniform float uSeed;
// The text box in uv (left, bottom, right, top): streaks and light dim under it.
uniform vec4 uText;
varying vec2 vUv;

float hash(float n) { return fract(sin(n * 12.9898 + uSeed) * 43758.5453); }

// A scene seen at speed: zoomed by z about the vanishing point and smeared
// along the line of flight, eight taps deep. Outside the picture is dark.
vec3 rush(sampler2D tex, vec2 uv, float z, float smear) {
  vec2 c = uv - uCentre;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    float f = float(i) / 7.0;
    vec2 q = uCentre + c / (z * (1.0 + smear * f));
    vec2 edge = smoothstep(0.0, 0.02, q) * smoothstep(0.0, 0.02, 1.0 - q);
    acc += texture2D(tex, clamp(q, 0.0, 1.0)).rgb * edge.x * edge.y;
  }
  return acc / 8.0;
}

// One layer of streaks: n lanes round the vanishing point, each a dash flying
// outward, travelled d along the flight so far.
float streaks(float ang, float r, float n, float d, float len, float salt) {
  float lane = floor(ang * n);
  float across = fract(ang * n) - 0.5;
  float h = hash(lane + salt);
  // Not every lane has a dash, and each has its own thickness.
  if (h < 0.35) return 0.0;
  float width = mix(0.06, 0.22, hash(lane + salt + 3.0));
  float line = smoothstep(width, 0.0, abs(across));
  // The dash: its head flies out, accelerating with distance (perspective).
  float head = pow(fract(h * 7.31 + d * mix(1.2, 2.4, hash(lane + salt + 5.0))), 2.0) * 1.7;
  float body = smoothstep(head - len, head, r) * step(r, head);
  return line * body * smoothstep(0.03, 0.2, r) * mix(0.4, 1.0, hash(lane + salt + 9.0));
}

void main() {
  float p = clamp(uP, 0.0, 1.0);
  // Speed: a hard punch, a long top, a brake.
  float speed = pow(sin(3.14159265 * p), 0.7);
  // Distance flown so far, for the streaks.
  float d = 0.5 - 0.5 * cos(3.14159265 * p);

  // Scan-line glitch at the top of the speed: rows tear sideways in bands,
  // re-rolled a few times through the peak.
  float glitch = smoothstep(0.82, 1.0, speed);
  vec2 uv = vUv;
  float roll = floor(p * 26.0);
  float band = floor(vUv.y * 64.0);
  float tear = step(0.78, hash(band * 1.7 + roll)) * (hash(band + roll * 3.1) - 0.5);
  uv.x += tear * 0.09 * glitch;

  // Leaving: the outgoing scene swells past the camera. Arriving: the
  // incoming one opens ahead and settles.
  float outZ = 1.0 + 6.0 * pow(smoothstep(0.0, 0.6, p), 2.0);
  float inZ = mix(0.4, 1.0, smoothstep(0.35, 1.0, p));
  vec3 from = rush(uFrom, uv, outZ, 0.45 * speed);
  vec3 to = rush(uTo, uv, inZ, 0.35 * speed);
  vec3 scene = mix(from, to, smoothstep(0.38, 0.62, p));
  // At speed the world drains to grey: only the hot light keeps colour.
  float luma = dot(scene, vec3(0.2126, 0.7152, 0.0722));
  scene = mix(scene, vec3(luma), 0.85 * speed) * (1.0 - 0.35 * speed);

  vec2 c = (uv - uCentre) * uAspect;
  float r = length(c);
  float ang = atan(c.y, c.x) / 6.28318530 + 0.5;
  float len = 0.04 + 0.5 * speed;
  float s = streaks(ang, r, 220.0, d * 3.0, len, 0.0)
          + 0.6 * streaks(ang, r, 90.0, d * 2.0, len * 1.4, 41.0);

  // The one hot light, dead ahead: a white core, a warm halo, and a thin
  // horizontal flare through it, as a lens draws a light that bright.
  vec3 hot = vec3(1.0, 0.93, 0.82);
  vec3 light = vec3(0.93, 0.95, 1.0) * s * 0.85;
  light += hot * (exp(-r * 70.0) * 1.6 + exp(-r * 7.0) * 0.35);
  light += hot * exp(-abs(c.y) * 220.0) * exp(-abs(c.x) * 2.2) * 0.45;

  vec2 inT = smoothstep(uText.xy - 0.06, uText.xy, vUv) * (1.0 - smoothstep(uText.zw, uText.zw + 0.06, vUv));
  float underText = inT.x * inT.y;
  light *= 1.0 - 0.8 * underText;

  vec3 col = scene + light * speed;
  // Scan lines over the torn frame, and a torn row now and then flashing.
  float lines = 0.5 + 0.5 * sin(gl_FragCoord.y * 2.0944);
  col *= 1.0 - 0.28 * glitch * lines;
  col += vec3(0.3) * glitch * step(0.94, hash(band * 5.3 + roll)) * step(0.55, hash(floor(vUv.x * 9.0) + band * 2.3 + roll)) * (1.0 - underText);
  gl_FragColor = vec4(col, 1.0);
}
`

/** The house text box, until `TransitionFactory`'s context carries it. */
const HOUSE_TEXT = { left: 0.04, top: 0.28, right: 0.66, bottom: 0.76 }

const createTransition: TransitionFactory = (ctx) => {
  // shortcut: reads `textBox` if a host passes one, else the house box; drop once scene.ts types it.
  const box = (ctx as { textBox?: typeof HOUSE_TEXT }).textBox ?? HOUSE_TEXT
  const centre = freeCentre(box)
  const uniforms = {
    uFrom: { value: null as Texture | null },
    uTo: { value: null as Texture | null },
    uP: { value: 0 },
    uAspect: { value: new Vector2(1, 1) },
    // uv is y up; the free centre is y down.
    uCentre: { value: new Vector2(centre.x, 1 - centre.y) },
    uSeed: { value: 0 },
    uText: { value: new Vector4(box.left, 1 - box.bottom, box.right, 1 - box.top) }
  }
  const material = new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms,
    depthTest: false,
    depthWrite: false
  })
  const geometry = new PlaneGeometry(2, 2)
  const scene = new Scene()
  scene.add(new Mesh(geometry, material))
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

  function resize(width: number, height: number): void {
    const a = width / Math.max(1, height)
    uniforms.uAspect.value.set(a >= 1 ? a : 1, a >= 1 ? 1 : 1 / a)
  }
  resize(ctx.width, ctx.height)

  // A new move - new streaks and tears - whenever the textures change or
  // progress jumps, since a host may reuse one pair of targets for every move.
  let lastFrom: Texture | null = null
  let lastTo: Texture | null = null
  let lastP = Number.NaN
  let move = 0

  return {
    durationMs: 720,
    frame(progress, from, to) {
      if (from !== lastFrom || to !== lastTo || !(Math.abs(progress - lastP) < 0.4)) {
        lastFrom = from
        lastTo = to
        move += 1
        uniforms.uSeed.value = (move * 17.17) % 100
      }
      uniforms.uFrom.value = from
      uniforms.uTo.value = to
      lastP = progress
      uniforms.uP.value = progress
      ctx.renderer.render(scene, camera)
    },
    resize,
    dispose() {
      geometry.dispose()
      material.dispose()
    }
  }
}

export default createTransition
