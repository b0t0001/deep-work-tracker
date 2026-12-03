/**
 * `warp`: the default move between slides, and so the most-seen piece of the
 * story. The house camera flies on: it surges forward into the outgoing scene,
 * which stretches into streaks as it rushes past, runs a corridor of light,
 * and decelerates into the incoming scene opening ahead of it.
 *
 * Nod: *2001*'s Stargate, whose corridor was made by slit-scan - a slit of
 * colour dragged past a long exposure, so light becomes bands streaming
 * towards the viewer. Here the bands are the story's spectrum on two walls of
 * a corridor, and the corridor turns to a new angle and a new pair of colours
 * on every move, so no two steps look alike while all of them feel like one
 * continuous flight.
 *
 * A pure function of `progress`: Back plays the same move with progress
 * running 1 to 0, which is the flight in reverse - the incoming scene recedes
 * and the outgoing one rushes back.
 *
 * One full-screen quad, one draw call, no allocation per frame.
 */
import {
  Color,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4
} from 'three'
import type { Texture } from 'three'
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
uniform float uAngle;
uniform float uSeed;
uniform vec3 uBandA;
uniform vec3 uBandB;
uniform vec3 uBandC;
// The text box in uv (left, bottom, right, top): the corridor dims under it.
uniform vec4 uText;
varying vec2 vUv;

float hash(float n) { return fract(sin(n * 12.9898 + uSeed) * 43758.5453); }

// A scene seen at speed: zoomed by z about the centre and smeared along the
// line of flight, sampled at six depths behind the current one. Outside the
// picture is dark, so a scene still far ahead is a frame floating in the
// corridor rather than its edge pixels stretched across the screen.
vec3 rush(sampler2D tex, vec2 uv, float z, float smear) {
  vec2 c = uv - 0.5;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    float f = float(i) / 5.0;
    vec2 q = 0.5 + c / (z * (1.0 + smear * f));
    vec2 edge = smoothstep(0.0, 0.02, q) * smoothstep(0.0, 0.02, 1.0 - q);
    acc += texture2D(tex, clamp(q, 0.0, 1.0)).rgb * edge.x * edge.y;
  }
  return acc / 6.0;
}

void main() {
  float p = clamp(uP, 0.0, 1.0);
  vec2 c = (vUv - 0.5) * uAspect;
  float r = length(c);

  // Speed: up through the first half, down through the second.
  float speed = sin(3.14159265 * p);
  // Leaving: the outgoing scene swells past the camera (zoom 1 to 6).
  float outZ = 1.0 + 5.0 * pow(smoothstep(0.0, 0.62, p), 2.0);
  // Arriving: the incoming scene opens ahead and settles (zoom 0.55 to 1),
  // seen through an iris that widens from the vanishing point.
  float inK = smoothstep(0.38, 1.0, p);
  float inZ = mix(0.55, 1.0, inK);
  vec3 from = rush(uFrom, vUv, outZ, 0.35 * speed);
  vec3 to = rush(uTo, vUv, inZ, 0.25 * speed);
  float iris = smoothstep(inK * 1.25 - 0.08, inK * 1.25, r);
  float handover = smoothstep(0.32, 0.6, p);
  vec3 scene = mix(from, mix(to, from * 0.25, iris), handover);

  // The Stargate: a corridor of two walls of light, turned by uAngle. A
  // point at distance d from the vanishing line is on a wall at depth 1/d;
  // bands run along the depth axis and stream towards the camera.
  vec2 w = vec2(cos(uAngle) * c.x + sin(uAngle) * c.y, -sin(uAngle) * c.x + cos(uAngle) * c.y);
  float d = max(abs(w.y), 0.002);
  float depth = 0.18 / d;
  float across = w.x / d;
  float travel = depth + p * 9.0;
  float lane = floor(across * 3.0);
  float slit = pow(0.5 + 0.5 * sin(across * 23.0 + hash(lane) * 6.28), 8.0);
  float pulse = 0.55 + 0.45 * sin(travel * 2.2 + hash(lane + 7.0) * 6.28);
  float which = hash(lane + 3.0);
  vec3 band = which < 0.4 ? uBandA : which < 0.8 ? uBandB : uBandC;
  // Under the slits, a broad wash of the same colour: the slit-scan's bands
  // are fields of colour with fine lines in them, not lines alone.
  float wash = 0.22 * (0.5 + 0.5 * sin(across * 2.1 + hash(lane + 11.0) * 6.28));
  // Thin near the vanishing line (far away), bright at the edges, none at all
  // when standing still.
  float wall = smoothstep(0.015, 0.25, d) * (1.0 - smoothstep(0.9, 1.6, r));
  vec3 light = band * (slit * pulse + wash) * wall * 1.1;
  // A thread of white at the vanishing line: the point being flown towards.
  light += vec3(1.0, 0.98, 0.95) * exp(-d * 120.0) * 0.35;

  // The corridor only at speed: the scenes stay readable at either end.
  float corridor = pow(speed, 3.5);
  // Dim the light under the text, which stays up through the move, so the
  // headline and caption hold their contrast at full speed.
  vec2 inT = smoothstep(uText.xy - 0.06, uText.xy, vUv) * (1.0 - smoothstep(uText.zw, uText.zw + 0.06, vUv));
  light *= 1.0 - 0.8 * inT.x * inT.y;
  vec3 col = scene * (1.0 - 0.55 * corridor) + light * corridor;
  gl_FragColor = vec4(col, 1.0);
}
`

/** Pick three spectrum colours for move n, rotating so neighbours differ. */
function bands(spectrum: readonly string[], n: number): Vector3[] {
  const list = spectrum.length > 0 ? spectrum : ['#7c5cff', '#22d3ee', '#f472b6']
  return [0, 1, 2].map((k) => {
    const c = new Color(list[(n * 2 + k) % list.length])
    return new Vector3(c.r, c.g, c.b)
  })
}

/** The house text box, until `TransitionFactory`'s context carries it. */
const HOUSE_TEXT = { left: 0.04, top: 0.28, right: 0.66, bottom: 0.76 }

function textUv(ctx: object): Vector4 {
  // shortcut: reads `textBox` if a host passes one, else the house box; drop once scene.ts types it.
  const t = (ctx as { textBox?: typeof HOUSE_TEXT }).textBox ?? HOUSE_TEXT
  return new Vector4(t.left, 1 - t.bottom, t.right, 1 - t.top)
}

const createTransition: TransitionFactory = (ctx) => {
  const uniforms = {
    uFrom: { value: null as Texture | null },
    uTo: { value: null as Texture | null },
    uP: { value: 0 },
    uAspect: { value: new Vector2(1, 1) },
    uAngle: { value: 0 },
    uSeed: { value: 0 },
    uBandA: { value: new Vector3() },
    uBandB: { value: new Vector3() },
    uBandC: { value: new Vector3() },
    uText: { value: textUv(ctx) }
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

  // A new move - a new angle and colours - whenever the textures change or
  // progress jumps, since a host may reuse one pair of targets for every move.
  let lastFrom: Texture | null = null
  let lastTo: Texture | null = null
  let lastP = Number.NaN
  let move = 0
  function begin(): void {
    move += 1
    // The golden angle, so successive corridors never line up.
    uniforms.uAngle.value = (move * 2.39996) % Math.PI
    uniforms.uSeed.value = (move * 17.17) % 100
    const [a, b, c] = bands(ctx.palette.spectrum, move)
    uniforms.uBandA.value.copy(a)
    uniforms.uBandB.value.copy(b)
    uniforms.uBandC.value.copy(c)
  }

  return {
    durationMs: 780,
    frame(progress, from, to) {
      if (from !== lastFrom || to !== lastTo || !(Math.abs(progress - lastP) < 0.4)) {
        lastFrom = from
        lastTo = to
        begin()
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
