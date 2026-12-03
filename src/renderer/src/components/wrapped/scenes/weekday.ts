/**
 * The weekday slide: seven standing stones in a ring, each as tall as that
 * weekday's hours of flexible work, under a storm-lit watercolour sky. The
 * winner stands at the back of the ring in gold, with a pillar of light
 * rising off it and a double rainbow over it.
 *
 * The nod is Constable's *Stonehenge* (1835): the stones dark and granular
 * against a wet sky breaking open, the double rainbow arching over them.
 *
 * Draw calls: sky, ground, stones, beams, rainbow, flare - six.
 */
import {
  AdditiveBlending,
  BoxGeometry,
  CircleGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3
} from 'three'
import { weekdayPillars } from '@shared/wrappedScenes/weekday'
import { FOG, HAZE, HERO_GLOW, HERO_GOLD } from '../look'
import type { SceneFactory } from '../scene'
import {
  GLSL_NOISE,
  backdrop,
  calmUniforms,
  disposeAll,
  drift,
  ease,
  frame,
  freeArea,
  hazeScene,
  houseCamera,
  shaderColor,
  spectrumAt
} from '../kitC'

const RING = 7.5
const TALLEST = 7
const STUB = 0.45
const DEPTH = 70
/** The intro: stones rise, the winner last, then its light and the rainbow. */
const RISE_END = 2400
const SETTLED = 4400

const FOG_GLSL = /* glsl */ `
uniform vec3 haze;
uniform vec2 fogRange;
vec3 fogged(vec3 c, float dist) { return mix(c, haze, smoothstep(fogRange.x, fogRange.y, dist)); }
`

const weekday: SceneFactory = (ctx) => {
  const pillars = weekdayPillars(ctx.rows, ctx.allRows)
  const most = Math.max(...pillars.map((p) => p.hours), 1e-6)
  const winnerAt = Math.max(
    0,
    pillars.findIndex((p) => p.winner)
  )
  const scene = hazeScene(DEPTH)
  const camera = houseCamera(ctx.width, ctx.height, ctx.textBox)
  const pixelRatio = ctx.renderer.getPixelRatio()
  const calm = calmUniforms(ctx.width, ctx.height, ctx.textBox, pixelRatio)
  const fogUniforms = {
    haze: { value: shaderColor(HAZE) },
    fogRange: { value: [FOG.near * DEPTH, FOG.far * DEPTH] }
  }
  const time = { value: 0 }

  // The ring is turned so the winner stands at the back, framed by the gap
  // between the two front stones (seven is odd, so there always is one).
  const angleOf = (i: number): number => Math.PI + ((i - winnerAt) * 2 * Math.PI) / 7
  const positionOf = (i: number): Vector3 =>
    new Vector3(Math.sin(angleOf(i)) * RING, 0, Math.cos(angleOf(i)) * RING)
  const heightOf = (i: number): number => STUB + (TALLEST - STUB) * (pillars[i].hours / most)
  const heroTop = new Vector3(0, heightOf(winnerAt), -RING)

  /* ---------------- sky: a storm breaking open over the winner ---------- */
  const sky = backdrop(
    /* glsl */ `
    precision highp float;
    varying vec2 vUv;
    uniform float time;
    uniform float horizon;
    uniform float breakX;
    uniform vec3 haze;
    ${GLSL_NOISE}
    void main() {
      float q = calm();
      float tt = time * 0.00002 * (1.0 - 0.8 * q);
      vec2 p = vec2(vUv.x * resolution.x / resolution.y, vUv.y);
      // Domain-warped wash: the clouds pool and run like wet pigment.
      vec2 w = vec2(fbm(p * 1.6 + tt * 6.0), fbm(p * 1.6 - tt * 4.0 + 3.1));
      float cloud = fbm(p * 2.2 + w * 1.4 + vec2(tt * 10.0, 0.0));
      float h = clamp((vUv.y - horizon) / (1.0 - horizon), 0.0, 1.0);
      vec3 top = vec3(0.09, 0.105, 0.15);
      vec3 mid = vec3(0.36, 0.40, 0.48);
      vec3 light = vec3(0.93, 0.90, 0.86);
      // The break in the storm sits low, behind the winner.
      float dx = (vUv.x - breakX) * resolution.x / resolution.y;
      float gap = exp(-dx * dx * 1.4) * (1.0 - smoothstep(0.0, 0.75, h));
      vec3 c = mix(mid, top, smoothstep(0.0, 0.9, h));
      float dark = smoothstep(0.4, 0.85, cloud);
      c = mix(c, top * 0.75, dark * 0.75);
      c = mix(c, light, gap * (1.0 - dark * 0.75));
      // Shafts of rain hanging from the darkest cloud.
      float rain = smoothstep(0.55, 0.8, cloud) * smoothstep(0.5, 1.0, noise(vec2((p.x + p.y * 0.25) * 60.0, 0.0)));
      c = mix(c, top * 0.8, rain * 0.25 * (1.0 - h));
      // Wet edges: pigment collects where a wash dried.
      float edge = 1.0 - smoothstep(0.0, 0.035, abs(cloud - 0.52));
      c *= 1.0 - edge * 0.1;
      // Cold paper: a faint tooth, fixed, not grain.
      c *= 0.96 + 0.06 * noise(gl_FragCoord.xy * 0.35);
      // Quieter where the text sits.
      c = mix(c, mix(c, vec3(dot(c, vec3(0.33))), 0.5) * 0.4, q);
      c = mix(haze, c, smoothstep(-0.01, 0.12, vUv.y - horizon));
      gl_FragColor = vec4(c, 1.0);
    }
  `,
    {
      ...calm,
      time,
      horizon: { value: 0.4 },
      breakX: { value: 0.5 },
      haze: fogUniforms.haze
    }
  )
  scene.add(sky)

  /* ---------------- ground: a dark wet wash ----------------------------- */
  const ground = new Mesh(
    new CircleGeometry(DEPTH * 4, 48),
    new ShaderMaterial({
      uniforms: { ...fogUniforms, ...calm },
      vertexShader: /* glsl */ `
        varying vec3 vW;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec3 vW;
        ${GLSL_NOISE}
        ${FOG_GLSL}
        void main() {
          float n = fbm(vW.xz * 0.18);
          vec3 c = mix(vec3(0.045, 0.06, 0.06), vec3(0.11, 0.125, 0.12), n);
          // The stones stand in a worn circle.
          float r = length(vW.xz);
          c *= 1.0 - 0.35 * exp(-pow((r - ${RING.toFixed(1)}) * 0.7, 2.0));
          gl_FragColor = vec4(fogged(c, distance(vW, cameraPosition)), 1.0);
        }
      `
    })
  )
  ground.rotation.x = -Math.PI / 2
  scene.add(ground)

  /* ---------------- stones ---------------------------------------------- */
  const stoneGeometry = new BoxGeometry(1.3, 1, 0.8)
  stoneGeometry.translate(0, 0.5, 0)
  const tints = new Float32Array(21)
  const glows = new Float32Array(7)
  pillars.forEach((p, i) => {
    const c = p.winner ? shaderColor(HERO_GOLD) : shaderColor('#d6e0ec')
    c.toArray(tints, i * 3)
    glows[i] = p.winner ? 1 : 0.08 + 0.22 * (p.hours / most)
  })
  stoneGeometry.setAttribute('aTint', new InstancedBufferAttribute(tints, 3))
  stoneGeometry.setAttribute('aGlow', new InstancedBufferAttribute(glows, 1))
  const stones = new InstancedMesh(
    stoneGeometry,
    new ShaderMaterial({
      uniforms: {
        ...fogUniforms,
        time,
        lightDir: { value: new Vector3(0.2, 0.7, -0.7).normalize() }
      },
      vertexShader: /* glsl */ `
        attribute vec3 aTint;
        attribute float aGlow;
        varying vec3 vN; varying vec3 vW; varying vec2 vUv; varying float vY;
        varying vec3 vTint; varying float vGlow;
        void main() {
          vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vW = w.xyz; vUv = uv; vY = position.y; vTint = aTint; vGlow = aGlow;
          vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec3 vN; varying vec3 vW; varying vec2 vUv; varying float vY;
        varying vec3 vTint; varying float vGlow;
        uniform vec3 lightDir;
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float noise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
        }
        ${FOG_GLSL}
        void main() {
          vec3 n = normalize(vN);
          vec3 v = normalize(cameraPosition - vW);
          float lit = max(dot(n, lightDir), 0.0) * 0.6 + 0.2 * (n.y * 0.5 + 0.5);
          // The storm breaks behind the ring, so the stones' edges catch it.
          float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
          // Granulation: pigment settling in the stone's tooth.
          float g = noise(vW.xy * 3.1 + vW.z * 2.3) * 0.6 + noise(vW.zy * 7.0) * 0.4;
          vec3 c = mix(vec3(0.07, 0.075, 0.09), vec3(0.34, 0.33, 0.33), lit) * (0.75 + 0.5 * g);
          c += vec3(0.55, 0.58, 0.62) * rim * 0.5;
          // A wash darkens where it pools, at the edges of each face.
          vec2 e = abs(vUv - 0.5) * 2.0;
          c *= 1.0 - 0.3 * smoothstep(0.75, 1.0, max(e.x, e.y));
          // Light held inside the stone, brighter as it climbs.
          float rise = smoothstep(0.0, 1.0, vY);
          // Lit from within, but still a stone: shaded, grained, rimmed.
          vec3 held = vTint * (0.3 + 0.55 * lit + 0.6 * rim) * (0.7 + 0.45 * g) * (0.75 + 0.45 * rise);
          c = mix(c, held, vGlow * 0.9);
          gl_FragColor = vec4(fogged(c, distance(vW, cameraPosition)), 1.0);
        }
      `
    }),
    7
  )
  const lean = pillars.map((_, i) => ((i * 7919) % 11) / 11 - 0.5)
  const placeStones = (rise: (i: number) => number): void => {
    const m = new Matrix4()
    const q = new Quaternion()
    const up = new Vector3(0, 1, 0)
    for (let i = 0; i < 7; i += 1) {
      q.setFromAxisAngle(up, angleOf(i))
      q.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), lean[i] * 0.06))
      m.compose(positionOf(i), q, new Vector3(1, Math.max(0.001, heightOf(i) * rise(i)), 1))
      stones.setMatrixAt(i, m)
    }
    stones.instanceMatrix.needsUpdate = true
  }
  scene.add(stones)

  /* ---------------- beams: light rising off each stone ----------------- */
  const beamGeometry = new InstancedBufferGeometry()
  beamGeometry.copy(
    new PlaneGeometry(1, 1).translate(0, 0.5, 0) as unknown as InstancedBufferGeometry
  )
  const beamBase = new Float32Array(28)
  const beamTint = new Float32Array(21)
  pillars.forEach((p, i) => {
    const at = positionOf(i)
    beamBase.set([at.x, 0, at.z, 0], i * 4)
    ;(p.winner ? shaderColor(HERO_GLOW) : shaderColor('#cfdcf0')).toArray(beamTint, i * 3)
  })
  const beamAttr = new InstancedBufferAttribute(beamBase, 4)
  beamGeometry.setAttribute('aBase', beamAttr)
  beamGeometry.setAttribute('aTint', new InstancedBufferAttribute(beamTint, 3))
  beamGeometry.instanceCount = 7
  const beams = new Mesh(
    beamGeometry,
    new ShaderMaterial({
      uniforms: { time },
      vertexShader: /* glsl */ `
        attribute vec4 aBase; // x, top of stone, z, strength
        attribute vec3 aTint;
        varying vec2 vUv; varying vec3 vTint; varying float vStrength;
        void main() {
          vUv = uv; vTint = aTint; vStrength = aBase.w;
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          float h = 4.0 + 10.0 * aBase.w;
          vec3 w = vec3(aBase.x, aBase.y, aBase.z) + right * position.x * (1.1 + aBase.w * 0.9) + vec3(0.0, position.y * h, 0.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv; varying vec3 vTint; varying float vStrength;
        uniform float time;
        void main() {
          float x = (vUv.x - 0.5) * 2.0;
          float core = exp(-x * x * 9.0);
          float fade = pow(1.0 - vUv.y, 2.2) * smoothstep(0.0, 0.04, vUv.y);
          float shimmer = 0.85 + 0.15 * sin(vUv.y * 18.0 - time * 0.002);
          gl_FragColor = vec4(vTint * core * fade * shimmer * vStrength * 0.8, 1.0);
        }
      `,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false
    })
  )
  beams.frustumCulled = false
  scene.add(beams)

  /* ---------------- the double rainbow over the winner ----------------- */
  const bands = [0, 1, 2, 3, 4].map((i) =>
    spectrumAt(ctx.palette.spectrum, i, '#7aa2ff').convertLinearToSRGB()
  )
  const rainbow = new Mesh(
    new PlaneGeometry(64, 32),
    new ShaderMaterial({
      uniforms: {
        ...calm,
        appear: { value: 0 },
        b0: { value: bands[0] },
        b1: { value: bands[1] },
        b2: { value: bands[2] },
        b3: { value: bands[3] },
        b4: { value: bands[4] }
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        uniform float appear;
        uniform vec3 b0; uniform vec3 b1; uniform vec3 b2; uniform vec3 b3; uniform vec3 b4;
        ${GLSL_NOISE}
        vec3 band(float s) {
          s = clamp(s, 0.0, 1.0) * 4.0;
          if (s < 1.0) return mix(b0, b1, s);
          if (s < 2.0) return mix(b1, b2, s - 1.0);
          if (s < 3.0) return mix(b2, b3, s - 2.0);
          return mix(b3, b4, s - 3.0);
        }
        void main() {
          vec2 p = (vUv - vec2(0.5, 0.0)) * vec2(2.0, 1.0);
          float r = length(p);
          float primary = smoothstep(0.64, 0.70, r) * (1.0 - smoothstep(0.79, 0.85, r));
          float secondary = smoothstep(0.87, 0.91, r) * (1.0 - smoothstep(0.96, 1.0, r));
          vec3 c = primary * band((r - 0.68) / 0.14) + secondary * band(1.0 - (r - 0.89) / 0.09) * 0.55;
          float a = max(primary, secondary * 0.55);
          // A watercolour wash: uneven, fading toward the ground and the ends.
          float wash = 0.55 + 0.45 * fbm(vUv * vec2(9.0, 4.0));
          a *= wash * smoothstep(0.02, 0.35, vUv.y) * appear * (1.0 - 0.75 * calm());
          gl_FragColor = vec4(mix(c, vec3(0.8), 0.25), a * 0.3);
        }
      `,
      transparent: true,
      depthWrite: false
    })
  )
  rainbow.position.set(0, -3, -RING - 34)
  scene.add(rainbow)

  /* ---------------- the winner's flare ---------------------------------- */
  const flare = new Mesh(
    new PlaneGeometry(1, 1),
    new ShaderMaterial({
      uniforms: { time, strength: { value: 0 }, tint: { value: shaderColor(HERO_GLOW) } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          mv.xy += position.xy * 7.0;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        uniform float time; uniform float strength; uniform vec3 tint;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          float glow = exp(-r * 5.0) * 1.2 + exp(-r * 14.0);
          float rays = pow(abs(cos(atan(p.y, p.x) * 3.0)), 24.0) * exp(-r * 3.0) * 0.5;
          float pulse = 0.9 + 0.1 * sin(time * 0.0022);
          gl_FragColor = vec4(tint * (glow + rays) * strength * pulse, 1.0);
        }
      `,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      depthTest: false
    })
  )
  flare.position.copy(heroTop)
  flare.frustumCulled = false
  scene.add(flare)

  /* ---------------- frame --------------------------------------------- */
  let skipped = 0
  let distance = 0
  const setDistance = (): void => {
    distance = 25 / Math.pow(freeArea(ctx.textBox).scale, 0.5)
  }
  setDistance()
  const project = new Vector3()

  const draw = (t: number, still: boolean): void => {
    const at = Math.max(t, skipped)
    time.value = still ? 0 : t
    const d = still ? { orbit: 0, bob: 0 } : drift(t)
    camera.position.set(
      Math.sin(d.orbit) * distance,
      2.2 + d.bob * distance,
      Math.cos(d.orbit) * distance
    )
    camera.lookAt(0, 3.0, -1.5)

    placeStones((i) => {
      const start = i === winnerAt ? 1200 : 120 * ((i - winnerAt + 7) % 7)
      return 0.02 + 0.98 * ease(at, start, start + 1100)
    })
    pillars.forEach((p, i) => {
      const lit = ease(at, RISE_END - 300, RISE_END + 500)
      beamBase[i * 4 + 1] = heightOf(i)
      beamBase[i * 4 + 3] = (p.winner ? 1.2 : 0.12 + 0.4 * (p.hours / most)) * lit
    })
    beamAttr.needsUpdate = true
    const flareOn = ease(at, RISE_END, RISE_END + 600)
    ;(flare.material as ShaderMaterial).uniforms.strength.value = flareOn
    ;(rainbow.material as ShaderMaterial).uniforms.appear.value = ease(at, RISE_END + 200, SETTLED)

    // The storm breaks behind the winner, wherever the camera has put it.
    camera.updateMatrixWorld()
    project.copy(heroTop).project(camera)
    sky.material.uniforms.breakX.value = project.x * 0.5 + 0.5
    project.set(0, 0, -DEPTH * 3).project(camera)
    sky.material.uniforms.horizon.value = project.y * 0.5 + 0.5
    ctx.renderer.render(scene, camera)
  }

  return {
    introMs: 0,
    frame: (t) => draw(t, false),
    still: () => draw(SETTLED + 1000, true),
    skipIntro: () => {
      skipped = SETTLED
    },
    resize: (width, height) => {
      frame(camera, width, height, ctx.textBox)
      calm.resolution.value = [width * pixelRatio, height * pixelRatio]
    },
    dispose: () => disposeAll(scene)
  }
}

export default weekday
