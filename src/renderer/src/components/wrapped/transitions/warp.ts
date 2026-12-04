/**
 * `warp`: the default move between slides, and so the most-seen piece of the
 * story. One long dolly: the camera keeps travelling forward, the outgoing
 * scene swells gently past it, and the next one is already coming at you and
 * decelerating to rest. The handover is a cross-dissolve two thirds of the way
 * in, so the last third is the arrival settling - one direction, longer.
 *
 * It used to punch forward, drain the world to grey, fill the frame with white
 * speed streaks round one hot light and burn out to WHITE before thinning away
 * on the next slide. The user cut it on 12/04/2026: *"the time jump transition
 * no longer is very good... it's too like flashy, yk? i need something buttery
 * smooth"*. So the move is carried entirely by motion now. **Nothing here may
 * spike the frame's brightness** - no burnout, no bloom, no hot light, no
 * streaks exploding from the centre. The mean luminance only ever walks
 * between the two scenes' own levels, which is what a dolly looks like.
 *
 * Both scenes are magnified throughout (z >= 1), never minified. A z below 1
 * samples outside the picture and paints a black border round the incoming
 * slide, which is a luminance dip at the edges and reads as a frame dropping
 * in rather than a camera arriving.
 *
 * The flight heads for the point the scenes frame their subject on (the centre
 * of the space the text leaves), so the camera travels at the thing the slide
 * was about and arrives at the next one's.
 *
 * A pure function of `progress`: Back plays the same move with progress
 * running 1 to 0, which is the flight in reverse.
 *
 * One full-screen quad, one draw call, no allocation per frame.
 */
import { Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2 } from 'three'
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
uniform vec2 uCentre;
varying vec2 vUv;

// A scene moving toward the camera: magnified by z about the vanishing point
// and smeared a little along the line of flight. z is never below 1, so no tap
// ever leaves the picture and there is no dark edge to fade.
vec3 travel(sampler2D tex, vec2 uv, float z, float smear) {
  vec2 c = uv - uCentre;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    float f = float(i) / 5.0;
    acc += texture2D(tex, uCentre + c / (z * (1.0 + smear * f))).rgb;
  }
  return acc / 6.0;
}

void main() {
  float p = clamp(uP, 0.0, 1.0);
  // Smootherstep: zero velocity at both ends, so the move eases in and out
  // with no stutter where it meets a slide sitting still.
  float e = p * p * p * (p * (p * 6.0 - 15.0) + 10.0);
  // One gentle bell for the smear. Zero at both ends for the same reason.
  float speed = sin(3.14159265 * p);

  // The outgoing scene accelerates past; the incoming one is already rushing
  // at the camera and brakes to rest. Same direction, so the move is one
  // continuous travel through the handover rather than two gestures.
  vec3 from = travel(uFrom, vUv, mix(1.0, 2.2, e), 0.10 * speed);
  vec3 to = travel(uTo, vUv, mix(1.5, 1.0, e), 0.08 * speed);

  // The handover is done by 0.65, leaving the last third to the arrival
  // settling - the "one direction, longer" the user asked for. A dissolve
  // always shows both scenes, so there is no moment with neither on screen.
  gl_FragColor = vec4(mix(from, to, smoothstep(0.25, 0.65, p)), 1.0);
}
`

const createTransition: TransitionFactory = (ctx) => {
  const centre = freeCentre(ctx.textBox)
  const uniforms = {
    uFrom: { value: null as Texture | null },
    uTo: { value: null as Texture | null },
    uP: { value: 0 },
    // uv is y up; the free centre is y down.
    uCentre: { value: new Vector2(centre.x, 1 - centre.y) }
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

  return {
    durationMs: 1100,
    frame(progress, from, to) {
      uniforms.uFrom.value = from
      uniforms.uTo.value = to
      uniforms.uP.value = progress
      ctx.renderer.render(scene, camera)
    },
    // Nothing here is sized in pixels: the move is in uv, about the same
    // vanishing point at every aspect.
    resize() {
      // Nothing to do.
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    }
  }
}

export default createTransition
