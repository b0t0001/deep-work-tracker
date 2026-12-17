/**
 * The blossom walk's falling petals: `SPECKS` far specks and `NEAR + GUST_EXTRA`
 * near petals and blooms, ported from the approved mockup's `P` and `N`
 * (`notes/wrapped-frames/proto/12-course-blossom-walk.html`).
 *
 * They live in the world, so you walk through them, and fall at their own
 * speed; a gust carries each one by its own `gk`. That per-petal drift is
 * state, so each petal is stepped on the CPU in fixed Float64 buffers (world
 * positions in doubles, so a long walk loses nothing), recycled to the top of
 * the air when it leaves the view, and projected into fixed Float32 buffers
 * uploaded once a frame. The shaders only place and paint. Nothing is
 * allocated per frame.
 *
 * The last 1,100 specks and every fourth near petal respawn only in the part of
 * the world that projects to screen upper-left (behind and to the left): the
 * user's standing request, the mirror of the mockup's flipped region.
 *
 * Under the text a petal keeps its place over the pale patch
 * (`textMask()`): lifted toward white there, never faded. Nothing is laid over the text.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NormalBlending,
  Points,
  ShaderMaterial,
  Vector4,
  type IUniform,
  type Texture,
  type Vector2
} from 'three'
import { GUST_EXTRA, NEAR, SPECKS, beam } from '@shared/wrappedScenes/walk'
import { display } from '../../contrast'
import { TEXT_MASK_GLSL } from '../../textMask'
import type { Uv } from './atlas'

const N = NEAR + GUST_EXTRA
/** Specks from here on respawn only upper-left (the mockup's `i >= 3900`). */
const UL_FROM = SPECKS - 1100

const SPECK_VERT = /* glsl */ `
uniform vec2 uRes;
attribute vec4 aS;
varying vec4 vS;
void main(){
  vS=aS;
  if(aS.z<=0.){ gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=0.; return; }
  gl_Position=vec4(position.x/uRes.x*2.-1.,1.-position.y/uRes.y*2.,0.,1.);
  gl_PointSize=max(aS.x,aS.y)+2.;
}
`
const SPECK_FRAG = /* glsl */ `
${TEXT_MASK_GLSL}
vec3 lift(vec3 c){
  float L=dot(c,vec3(.2126,.7152,.0722));
  return mix(c,vec3(1.),textMask()*clamp((.78-L)/max(1.-L,1e-4),0.,1.));
}
uniform vec3 uPink;
varying vec4 vS;
void main(){
  // a soft oval w x h centred in the point: a petal, never a block
  vec2 p=(gl_PointCoord-.5)*(max(vS.x,vS.y)+2.)/(vS.xy*.5);
  float k=1.-smoothstep(.55,1.,length(p));
  if(k<=0.) discard;
  gl_FragColor=vec4(lift(vS.w>.5?vec3(1.):uPink),vS.z*k);
}
`

const NEAR_VERT = /* glsl */ `
uniform vec2 uRes;uniform vec4 uUv[8];
attribute vec4 aA;attribute vec4 aB;
varying vec2 vUv;varying vec2 vGold;varying float vAlpha;varying float vGoldA;
void main(){
  if(aA.z<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
  // the mockup's canvas transform: translate, rotate, scale(1, tilt), y down
  vec2 q=vec2(position.x,position.y*aB.x)*aA.z;
  float c=cos(aA.w),s=sin(aA.w);
  vec2 P=aA.xy+vec2(q.x*c-q.y*s,q.x*s+q.y*c);
  float idx=aB.w;
  bool bloom=idx==0.||idx==1.||idx==4.;
  vec2 f=position.xy*.5+.5;
  vec4 cell=uUv[int(idx)];
  vUv=mix(cell.xy,cell.zw,f);
  vec4 gc=uUv[bloom?7:6];
  vGold=mix(gc.xy,gc.zw,f);
  vAlpha=aB.y;vGoldA=aB.z;
  gl_Position=vec4(P.x/uRes.x*2.-1.,1.-P.y/uRes.y*2.,0.,1.);
}
`
const NEAR_FRAG = /* glsl */ `
${TEXT_MASK_GLSL}
vec3 lift(vec3 c){
  float L=dot(c,vec3(.2126,.7152,.0722));
  return mix(c,vec3(1.),textMask()*clamp((.78-L)/max(1.-L,1e-4),0.,1.));
}
uniform sampler2D uAtlas;
varying vec2 vUv;varying vec2 vGold;varying float vAlpha;varying float vGoldA;
void main(){
  // the atlas is uploaded premultiplied; the gold is added over the petal, as 'lighter'
  vec4 t=texture2D(uAtlas,vUv);
  vec3 g=vGoldA>0.?texture2D(uAtlas,vGold).rgb*vGoldA:vec3(0.);
  float a=t.a*vAlpha;
  if(a<.004&&g.r<.004) discard;
  gl_FragColor=vec4(lift(t.rgb/max(t.a,1e-4))*a+g,a);
}
`

export type Petals = {
  specks: Points
  near: Mesh
  /**
   * `dt` seconds since the last frame (0 for a still); `x`, `y`, `th` the camera;
   * `O`, `S` the view centre and the sun (device px, y down); `F` the focal
   * length; `open` the beams' opening; `g` the gust.
   */
  update(
    t: number,
    dt: number,
    x: number,
    y: number,
    th: number,
    O: Vector2,
    S: Vector2,
    F: number,
    open: number,
    g: number
  ): void
  dispose(): void
}

/** `shared` carries uRes and the letter mask's uniforms from the scene. */
export function createPetals(
  atlas: { texture: Texture; uv: Record<string, Uv> },
  shared: Record<string, IUniform>
): Petals {
  // the mockup's rng(5)
  let rs = (5 * 9301 + 49297) % 2147483647
  const R = (): number => (rs = (rs * 16807) % 2147483647) / 2147483647

  // ---- specks: x, y, z in the world; v, ph, tw, gk; white; upper-left
  const sx0 = new Float64Array(SPECKS)
  const sy0 = new Float64Array(SPECKS)
  const sz0 = new Float64Array(SPECKS)
  const sv = new Float32Array(SPECKS)
  const sph = new Float32Array(SPECKS)
  const stw = new Float32Array(SPECKS)
  const sgk = new Float32Array(SPECKS)
  const sPos = new Float32Array(SPECKS * 3)
  const sAttr = new Float32Array(SPECKS * 4)
  for (let i = 0; i < SPECKS; i++) {
    sv[i] = 0.9 + R() * 1.1
    sAttr[i * 4 + 3] = R() < 0.22 ? 1 : 0
    sph[i] = R() * 6.3
    stw[i] = R() * 6.3
    sgk[i] = 0.6 + R() * 0.8
  }

  // ---- near petals: x, y, z; v, ph, fq, rot, spin, tilt, tsp, gk; bloom, k
  const nx0 = new Float64Array(N)
  const ny0 = new Float64Array(N)
  const nz0 = new Float64Array(N)
  const np = new Float32Array(N * 8)
  const nBloom = new Uint8Array(N)
  const nK = new Uint8Array(N)
  const order = new Uint16Array(N)
  const nA = new Float32Array(N * 4)
  const nB = new Float32Array(N * 4)
  for (let i = 0; i < N; i++) {
    const o = i * 8
    np[o] = 0.45 + R() * 0.8
    np[o + 1] = R() * 6.3
    np[o + 2] = 0.5 + R() * 1.4
    np[o + 3] = R() * 6.3
    np[o + 4] = (R() - 0.5) * 2.4
    np[o + 5] = R() * 6.3
    np[o + 6] = 0.6 + R() * 1.6
    nBloom[i] = R() < 0.45 ? 1 : 0
    nK[i] = i % 2
    np[o + 7] = 0.6 + R() * 0.8
    order[i] = i
  }

  // the mockup's spawn: a disc of radius 14 round the camera, or the upper-left box
  let cx = 0
  let cy = 0
  let cc = 1
  let cs = 0
  let wx = 0
  let wy = 0
  let wz = 0
  const spawn = (top: boolean, ul: boolean): void => {
    const a = R() * 6.3
    const rad = Math.sqrt(R()) * 14
    // (ahead, left): negative ahead is screen-up, negative left screen-left
    const ah = ul ? -(2 + R() * 12) : Math.cos(a) * rad
    const le = ul ? -(2 + R() * 14) : Math.sin(a) * rad
    wx = cx + ah * cc - le * cs
    wy = cy + ah * cs + le * cc
    // from the top, at the far fade, so a respawn fades in rather than appearing
    wz = top ? 9.6 + R() * 0.4 : 0.4 + R() * 9.5
  }
  let seeded = false
  const seed = (): void => {
    seeded = true
    for (let i = 0; i < SPECKS; i++) {
      spawn(false, i >= UL_FROM)
      sx0[i] = wx
      sy0[i] = wy
      sz0[i] = wz
    }
    for (let i = 0; i < N; i++) {
      spawn(false, i % 4 === 0)
      nx0[i] = wx
      ny0[i] = wy
      nz0[i] = 0.4 + R() * 6
    }
  }

  const res = shared.uRes.value as Vector2
  const u = atlas.uv

  const sGeo = new BufferGeometry()
  const sPosA = new BufferAttribute(sPos, 3).setUsage(DynamicDrawUsage)
  const sAttrA = new BufferAttribute(sAttr, 4).setUsage(DynamicDrawUsage)
  sGeo.setAttribute('position', sPosA)
  sGeo.setAttribute('aS', sAttrA)
  const sMat = new ShaderMaterial({
    uniforms: { ...shared, uPink: { value: display('#ffa3c9') } },
    vertexShader: SPECK_VERT,
    fragmentShader: SPECK_FRAG,
    transparent: true,
    blending: NormalBlending,
    depthTest: false,
    depthWrite: false
  })
  const specks = new Points(sGeo, sMat)

  const nGeo = new InstancedBufferGeometry()
  nGeo.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)
  )
  nGeo.setIndex([0, 1, 2, 0, 2, 3])
  const nAA = new InstancedBufferAttribute(nA, 4).setUsage(DynamicDrawUsage)
  const nBA = new InstancedBufferAttribute(nB, 4).setUsage(DynamicDrawUsage)
  nGeo.setAttribute('aA', nAA)
  nGeo.setAttribute('aB', nBA)
  nGeo.instanceCount = N
  const nMat = new ShaderMaterial({
    uniforms: {
      ...shared,
      uAtlas: { value: atlas.texture },
      // 0-1 blooms, 2-3 petals, 4-5 the soft ones near the camera, 6-7 gold
      uUv: {
        value: [
          u.bloom0,
          u.bloom1,
          u.petal0,
          u.petal1,
          u.softBloom0,
          u.softPetal0,
          u.gold,
          u.goldBloom
        ].map((c) => new Vector4(...c))
      }
    },
    vertexShader: NEAR_VERT,
    fragmentShader: NEAR_FRAG,
    transparent: true,
    premultipliedAlpha: true,
    blending: NormalBlending,
    depthTest: false,
    depthWrite: false
  })
  const near = new Mesh(nGeo, nMat)
  specks.frustumCulled = near.frustumCulled = false

  return {
    specks,
    near,
    update: (t, dt, x, y, th, O, S, F, open, g) => {
      cx = x
      cy = y
      cc = Math.cos(th)
      cs = Math.sin(th)
      if (!seeded) seed()
      const W = res.x
      const H = res.y
      // wind carries petals in one world direction during a gust
      const gx = g * 1.6 * dt
      const gy = g * 0.6 * dt

      for (let i = 0; i < SPECKS; i++) {
        const k = sgk[i]
        sz0[i] -= sv[i] * dt
        sx0[i] += gx * k
        sy0[i] += gy * k
        const z = sz0[i]
        const dx = sx0[i] + 0.3 * Math.sin(t * 1.5 + sph[i]) - x
        const dy = sy0[i] - y
        const s = F / z
        const px = O.x + (-dx * cs + dy * cc) * s
        const py = O.y + (dx * cc + dy * cs) * s
        const a4 = i * 4
        sAttr[a4 + 2] = 0
        if (z < 0.4 || px < -W * 0.5 || px > W * 1.5 || py < -H * 0.6 || py > H * 1.6) {
          // a still draws no respawn, so every still() is the same frame
          if (dt === 0) continue
          spawn(true, i >= UL_FROM)
          sx0[i] = wx
          sy0[i] = wy
          sz0[i] = wz
          continue
        }
        // capped near 7 px at 1150; one that would grow past it fades out instead
        const raw = s * 0.06
        const cap = 0.006 * W
        const sz = Math.min(raw, cap)
        if (sz < 0.6 || px < 0 || px > W || py < 0 || py > H) continue
        const w = sz * (0.7 + 0.9 * Math.abs(Math.cos(t * 2.3 + stw[i])))
        const h = sz * 0.7
        sPos[i * 3] = px + w / 2
        sPos[i * 3 + 1] = py + h / 2
        sAttr[a4] = w
        sAttr[a4 + 1] = h
        sAttr[a4 + 2] =
          Math.min(0.9, (10 - z) / 2.5) *
          Math.min(1, (z - 0.4) / 0.8) *
          Math.min(1, Math.max(0, 2 - raw / cap))
      }

      for (let i = 0; i < N; i++) {
        nz0[i] -= np[i * 8] * dt
        nx0[i] += gx * np[i * 8 + 7] * 1.3
        ny0[i] += gy * np[i * 8 + 7] * 1.3
      }
      // far first, as the mockup's sort; insertion sort, the order barely changes a frame
      for (let i = 1; i < N; i++) {
        const v = order[i]
        let j = i - 1
        while (j >= 0 && nz0[order[j]] < nz0[v]) {
          order[j + 1] = order[j]
          j--
        }
        order[j + 1] = v
      }
      const spinK = 1 + 0.5 * g
      for (let n = 0; n < N; n++) {
        const i = order[n]
        const o = i * 8
        const a4 = n * 4
        nA[a4 + 2] = 0
        const z = nz0[i]
        const ph = np[o + 1]
        const fq = np[o + 2]
        const dx = nx0[i] + 0.25 * Math.sin(t * fq + ph) - x
        const dy = ny0[i] + 0.2 * Math.cos(t * fq * 1.2 + ph) - y
        const s = F / z
        const px = O.x + (-dx * cs + dy * cc) * s
        const py = O.y + (dx * cc + dy * cs) * s
        if (z < 0.35 || px < -W * 0.6 || px > W * 1.6 || py < -H * 0.7 || py > H * 1.7) {
          if (dt === 0) continue
          spawn(true, i % 4 === 0)
          nx0[i] = wx
          ny0[i] = wy
          // past the far fade (7), so it fades in as it falls
          nz0[i] = 7 + R() * 0.5
          continue
        }
        const vis = i >= NEAR ? Math.min(1, g * 1.6) : 1
        if (vis < 0.02) continue
        const bloom = nBloom[i] === 1
        const r = s * (bloom ? 0.2 : 0.11)
        if (r < 2.5 || px < -r || px > W + r || py < -r || py > H + r) continue
        const a = vis * Math.min(1, (7 - z) / 1.5) * Math.min(1, (z - 0.35) / 0.5)
        if (a < 0.02) continue
        const sa = Math.atan2(py - S.y, px - S.x)
        const gold =
          beam(sa - th, t) * open * Math.max(0, 1 - Math.hypot(px - S.x, py - S.y) / (W * 0.7))
        nA[a4] = px
        nA[a4 + 1] = py
        nA[a4 + 2] = r
        nA[a4 + 3] = np[o + 3] + t * np[o + 4] * spinK
        nB[a4] = 0.25 + 0.75 * Math.abs(Math.cos(t * np[o + 6] * spinK + np[o + 5]))
        nB[a4 + 1] = a * 0.92
        nB[a4 + 2] = gold > 0.05 ? a * Math.min(1, gold * 1.4) : 0
        nB[a4 + 3] = z < 1.2 ? (bloom ? 4 : 5) : bloom ? nK[i] : 2 + nK[i]
      }
      sPosA.needsUpdate = sAttrA.needsUpdate = true
      nAA.needsUpdate = nBA.needsUpdate = true
    },
    dispose: () => {
      sGeo.dispose()
      sMat.dispose()
      nGeo.dispose()
      nMat.dispose()
    }
  }
}
