/**
 * The blossom walk's grove: a fixed pool of `POOL` tree slots, written into
 * buffers sized once. The wood is one mesh (a trunk ribbon and up to `SEGS`
 * branch quads a slot, extruded to screen width in the vertex shader); the
 * blossoms are `POOL x BLOSSOMS_PER_TREE` instanced quads lying flat in the
 * world at their height. Ported from `makeTree` in
 * `notes/wrapped-frames/proto/12-course-blossom-walk.html`.
 *
 * Precision: every vertex is stored relative to its tree's base, and the
 * base's offset from the camera is worked out in doubles on the CPU each frame
 * (`uSlot`), so a long walk never feeds float32 a large coordinate.
 *
 * A slot is written when its tree enters `retained` (at most `budget` a frame)
 * and simply switched off when it leaves; a tree enters and leaves beyond the
 * view radius, so neither is ever seen.
 *
 * Draw order: the wood first, then the blossoms, both over the sky. Blossoms
 * are not sorted on the CPU (122,880 instances). A depth-only pass first writes
 * each blossom's solid core (alpha >= 0.5) at a depth from its height, then the
 * colour pass blends with the depth test on and depth writes off: a lower
 * (nearer) blossom covers a higher one whatever the instance order - the
 * mockup's far-before-near sort - and a soft edge never blocks what is behind
 * it, which a single depth-writing pass did as a dark outline round every bloom.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NormalBlending,
  ShaderMaterial,
  Vector2,
  Vector4,
  type IUniform,
  type Texture
} from 'three'
import { BLOSSOMS_PER_TREE, POOL, retained, type TreeSpec } from '@shared/wrappedScenes/walk'
import { TEXT_LINES, display } from '../../contrast'
import type { Uv } from './atlas'

const TRUNK = 15
/** The middle trunk sample's height as a share of the tree's (u = 0.5 in the trunk curve). */
const MID_H = 0.07 + 0.93 * Math.pow(0.5, 0.8)
/** Branch segments a slot can hold; past it the finest twigs are dropped (thickest are written first). */
export const SEGS = 96
/** Wood vertices a slot: two per trunk sample, four per branch segment. */
export const WV = TRUNK * 2 + SEGS * 4
const WI = (TRUNK - 1) * 6 + SEGS * 6
const BPT = BLOSSOMS_PER_TREE

// ---- the tree writer: module state, so writing a tree allocates nothing ----

let rs = 7
const r = (): number => (rs = (rs * 16807) % 2147483647) / 2147483647
const reseed = (seed: number): void => {
  rs = (seed * 9301 + 49297) % 2147483647 || 7
}

export type GroveBuffers = {
  pos: Float32Array
  prev: Float32Array
  next: Float32Array
  wood: Float32Array
  offset: Float32Array
  rotScale: Float32Array
  sprite: Float32Array
  phase: Float32Array
}

let B: GroveBuffers
let slotV = 0
let slotI = 0
let groove = 0
let full = 0
let wb = 0
let bx = 0
let by = 0
let nSeg = 0
let nBlossom = 0
/** Counting pass: clusters only count their items. */
let counting = false
let items = 0
/** Of every item, the share kept (stride accumulator) and the size that keeps the cover. */
let keep = 1
let acc = 0
let grow = 1
/** Overflow counters, for the check: segments and blossoms that did not fit. */
export const dropped = { segs: 0, blossoms: 0 }
// branch segments, collected by depth (0 = the base branches) before writing thickest first
const SEG_CAP = 512
const segBuf = new Float32Array(SEG_CAP * 6)
const segDepth = new Uint8Array(SEG_CAP)
let segN = 0

function vert(
  v: number,
  x: number,
  y: number,
  h: number,
  px: number,
  py: number,
  ph: number,
  nx: number,
  ny: number,
  nh: number,
  hw: number,
  u: number,
  cap: number
): void {
  const i = (slotV + v) * 3
  B.pos[i] = x
  B.pos[i + 1] = y
  B.pos[i + 2] = h
  B.prev[i] = px
  B.prev[i + 1] = py
  B.prev[i + 2] = ph
  B.next[i] = nx
  B.next[i + 1] = ny
  B.next[i + 2] = nh
  const j = (slotV + v) * 4
  B.wood[j] = hw
  B.wood[j + 1] = u
  B.wood[j + 2] = groove
  B.wood[j + 3] = cap
}

function cluster(x: number, y: number, h: number, kk: number): void {
  const n = Math.max(2, (5 * kk * (0.45 + 0.55 * full)) | 0)
  // neighbouring clusters share a patch, and a patch rustles as one
  const ph =
    Math.abs(
      Math.sin(
        Math.floor(x / 1.1) * 12.99 +
          Math.floor(y / 1.1) * 78.23 +
          Math.floor(h / 1.5) * 37.7 +
          groove
      ) * 43758.5
    ) % 1
  for (let i = 0; i < n; i++) {
    const a = r() * 6.3
    const rr = Math.sqrt(r()) * 0.42 * kk
    const rot = r() * 6.3
    const s2 = 0.17 * (0.7 + r() * 0.6)
    const al = 0.8 + r() * 0.2
    const sp = r() < 0.12 ? 3 : (r() * 3) | 0
    if (counting) {
      items++
      continue
    }
    acc += keep
    if (acc < 1) continue
    acc -= 1
    if (nBlossom >= BPT) {
      dropped.blossoms++
      continue
    }
    const k = slotI + nBlossom++
    B.offset[k * 3] = x + Math.cos(a) * rr
    B.offset[k * 3 + 1] = y + Math.sin(a) * rr
    B.offset[k * 3 + 2] = h
    B.rotScale[k * 2] = rot
    B.rotScale[k * 2 + 1] = s2 * grow
    // the sprite's index, with its alpha (0.8-1) packed into the fraction
    B.sprite[k] = sp + (al - 0.8) * 4.9
    B.phase[k] = ph * 6.3
  }
}

function branch(x: number, y: number, h: number, a: number, len: number, d: number): void {
  const ex = x + Math.cos(a) * len
  const ey = y + Math.sin(a) * len
  const eh = h + len * (0.2 + r() * 0.35)
  if (!counting && segN < SEG_CAP) {
    const o = segN * 6
    segBuf[o] = x
    segBuf[o + 1] = y
    segBuf[o + 2] = h
    segBuf[o + 3] = ex
    segBuf[o + 4] = ey
    segBuf[o + 5] = eh
    segDepth[segN++] = 3 - d
  }
  if (d <= 1)
    for (let i = 0; i < 2; i++) {
      const u = 0.3 + r() * 0.7
      cluster(x + (ex - x) * u, y + (ey - y) * u, h + (eh - h) * u, 1)
    }
  if (d > 0) {
    const n = r() < 0.35 * full ? 3 : 2
    for (let i = 0; i < n; i++) {
      if (d < 3 && r() < (1 - full) * 0.5) continue
      branch(
        ex,
        ey,
        eh,
        a + (i - (n - 1) / 2) * (0.55 + r() * 0.4),
        len * (0.62 + r() * 0.15),
        d - 1
      )
    }
  } else cluster(ex, ey, eh, 1.3)
}

/** The branches and blossom clusters, from the tree's seeded rng. */
function canopy(ht: number): void {
  const nb = 2 + Math.round(full * 4) + (r() < 0.3 ? 1 : 0)
  for (let j = 0; j < nb; j++) {
    const u = 0.55 + r() * 0.4
    const f = Math.pow(u, 1.3)
    branch(bx * f, by * f, ht * u, (j / nb) * 6.2832 + r() * 0.8, 0.9 + r() * 0.9, 3)
  }
  for (let i = 0; i < 3; i++) cluster(bx + (r() - 0.5) * 1.2, by + (r() - 0.5) * 1.2, ht + 0.2, 1.4)
}

/** Trunk sample `k`'s x (c 0), y (c 1) or height (c 2), relative to the base. */
function trunkAt(k: number, c: number, ht: number): number {
  const h = ht * (0.07 + 0.93 * Math.pow(k / (TRUNK - 1), 0.8))
  const f = Math.pow(h / ht, 1.3)
  return c === 0 ? bx * f : c === 1 ? by * f : h
}

/** Writes `t` into slot `slot` of `buffers`, zeroing whatever of the slot it does not use. */
export function writeTree(buffers: GroveBuffers, slot: number, t: TreeSpec): void {
  B = buffers
  slotV = slot * WV
  slotI = slot * BPT
  reseed(t.seed)
  groove = (t.seed % 997) + 0.5
  full = t.fullness
  wb = t.trunkBase
  bx = t.lean[0]
  by = t.lean[1]
  nSeg = 0
  nBlossom = 0
  segN = 0
  const ht = t.height
  // the trunk: from just above the camera to the crown, leaning in over the path
  for (let i = 0; i < TRUNK; i++) {
    const p = Math.max(0, i - 1)
    const n = Math.min(TRUNK - 1, i + 1)
    const u = i / (TRUNK - 1)
    const hw = (wb * (1 - 0.65 * u)) / 2
    for (let s = 0; s < 2; s++)
      vert(
        i * 2 + s,
        trunkAt(i, 0, ht),
        trunkAt(i, 1, ht),
        trunkAt(i, 2, ht),
        trunkAt(p, 0, ht),
        trunkAt(p, 1, ht),
        trunkAt(p, 2, ht),
        trunkAt(n, 0, ht),
        trunkAt(n, 1, ht),
        trunkAt(n, 2, ht),
        s === 0 ? hw : -hw,
        u,
        0
      )
  }
  // A full tree in the mockup carries ~700 blossoms against a slot's 320. Thin every
  // cluster evenly (not the last branches written) and grow what is kept so the
  // canopy covers the same sky: count first, then write.
  counting = true
  items = 0
  canopy(ht)
  counting = false
  keep = Math.min(1, BPT / Math.max(1, items))
  grow = Math.sqrt(1 / keep)
  acc = 0
  reseed(t.seed)
  canopy(ht)
  // branches, thickest first, so a full tree loses only its finest twigs
  for (let d = 0; d < 4; d++) {
    const ww = (wb * 0.32 * Math.pow(0.62, d)) / 2
    for (let q = 0; q < segN; q++) {
      if (segDepth[q] !== d) continue
      if (nSeg >= SEGS) {
        dropped.segs++
        continue
      }
      const o = q * 6
      const x = segBuf[o]
      const y = segBuf[o + 1]
      const h = segBuf[o + 2]
      const ex = segBuf[o + 3]
      const ey = segBuf[o + 4]
      const eh = segBuf[o + 5]
      const v = TRUNK * 2 + nSeg++ * 4
      vert(v, x, y, h, x, y, h, ex, ey, eh, ww, -1, -1)
      vert(v + 1, x, y, h, x, y, h, ex, ey, eh, -ww, -1, -1)
      vert(v + 2, ex, ey, eh, x, y, h, ex, ey, eh, ww, -1, 1)
      vert(v + 3, ex, ey, eh, x, y, h, ex, ey, eh, -ww, -1, 1)
    }
  }
  // what this tree does not use is degenerate (zero width / zero size)
  for (let v = TRUNK * 2 + nSeg * 4; v < WV; v++) B.wood[(slotV + v) * 4] = 0
  for (let k = nBlossom; k < BPT; k++) B.rotScale[(slotI + k) * 2 + 1] = 0
}

// ---- shaders ----

// uSlot: (x, y) of the tree's base from the camera, z = 0 empty or the sun side (+-1).
// 384 vec3s need more than WebGL2's minimum of 256 vertex uniform vectors; ANGLE/D3D11 gives 4096.
const PROJ = /* glsl */ `
uniform vec3 uSlot[${POOL}];
uniform vec2 uCS;uniform vec2 uRes;uniform vec2 uO;uniform float uF;
// device pixels, y down: O + (left, ahead) * F / h, relative to the slot's base
vec2 proj(vec3 p, vec2 o){
  vec2 q=o+p.xy;
  float ah=q.x*uCS.x+q.y*uCS.y,le=-q.x*uCS.y+q.y*uCS.x;
  return uO+vec2(le,ah)*uF/p.z;
}
vec4 clip(vec2 p,float z){ return vec4(p.x/uRes.x*2.-1.,1.-p.y/uRes.y*2.,z,1.); }
`

const WOOD_VERT = /* glsl */ `
${PROJ}
attribute vec3 aPrev;attribute vec3 aNext;attribute vec4 aWood;
varying float vLat;varying float vU;varying float vSeed;varying float vSun;
void main(){
  vec3 sl=uSlot[gl_VertexID/${WV}];
  if(abs(sl.z)<.5||aWood.x==0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vec2 P=proj(position,sl.xy),A=proj(aPrev,sl.xy),B=proj(aNext,sl.xy);
  vec2 d=B-A;float l=length(d);d=l>1e-4?d/l:vec2(0.,1.);
  vec2 n=vec2(-d.y,d.x);
  float side=sign(aWood.x),hw=max(.5,abs(aWood.x)*uF/position.z);
  vSun=sign(sl.z);
  P+=n*side*hw+d*aWood.w*hw;
  vLat=side;vU=aWood.y;vSeed=aWood.z;
  gl_Position=clip(P,0.);
}
`

// 1 under the measured text lines plus 2.5% W, feathered by uSoft (the sky's mask)
export const QUIET = /* glsl */ `
uniform vec2 uRes;uniform float uSoft;uniform vec4 uRect[${TEXT_LINES.length}];
float quiet(){
  float pad=0.025*uRes.x,m=0.;
  for(int i=0;i<${TEXT_LINES.length};i++){
    vec4 r=uRect[i];
    vec2 o=max(max(r.xy-gl_FragCoord.xy,gl_FragCoord.xy-r.zw),0.);
    m=max(m,1.-smoothstep(pad,pad+4.*uSoft,length(o)));
  }
  return m;
}
`

const WOOD_FRAG = /* glsl */ `
${QUIET}
uniform vec3 uWood;uniform vec3 uDark;uniform vec3 uLight;uniform vec3 uRim;
varying float vLat;varying float vU;varying float vSeed;varying float vSun;
float h1(float n){ return fract(sin(n)*43758.5453); }
float line(float at,float w,float fw){ return 1.-smoothstep(w,w+fw,abs(vLat-at)); }
void main(){
  float fw=max(fwidth(vLat),1e-4);
  vec3 c=uWood;
  if(vU>=0.){
    // bark: five grooves along the trunk, dark or faint light
    for(int i=0;i<5;i++){
      float fi=float(i),off=(h1(vSeed+fi*7.1)-.5)*1.35,s0=h1(vSeed+fi*3.3)*.3,len=.4+h1(vSeed+fi*5.7)*.5;
      if(vU<s0||vU>s0+len) continue;
      bool dark=h1(vSeed+fi*9.1)<.6;
      float k=line(off,max(.05,fw*.5),fw);
      c=mix(c,dark?uDark:uLight,k*(dark?.55:.25));
    }
    // the sun-side rim
    c=mix(c,uRim,line(.88*vSun,max(.07,fw*.5),fw)*.4);
  }
  float a=clamp(.5+(1.-abs(vLat))/fw,0.,1.);
  // the mockup faded the wood as one layer (x0.08); here every overlapping branch
  // would keep its own 8% and they stack dark behind the type, so it goes entirely
  a*=1.-quiet();
  gl_FragColor=vec4(c,a);
}
`

const BLOSSOM_VERT = /* glsl */ `
${PROJ}
attribute vec3 offset;attribute vec2 rotScale;attribute float sprite;attribute float phase;
uniform vec4 uUv[4];uniform float uT;uniform float uA;uniform float uGx;
varying vec2 vUv;varying float vAlpha;
void main(){
  vec3 sl=uSlot[gl_InstanceID/${BPT}];
  if(abs(sl.z)<.5||rotScale.y<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
  float cr=cos(rotScale.x),sr=sin(rotScale.x);
  vec2 w=offset.xy+mat2(cr,sr,-sr,cr)*position.xy*rotScale.y;
  vec2 P=proj(vec3(w,offset.z),sl.xy);
  // the patch rustles on its own, harder in a gust, and the gust pushes it over
  float ph2=fract(phase*7.13)*6.3,f1=1.6+fract(phase*3.71)*1.4,f2=3.+fract(phase*5.39)*2.5;
  P.x+=uA*(sin(uT*f1+phase)+.5*sin(uT*f2+ph2))+uGx;
  P.y+=uA*.7*cos(uT*f1*1.1+ph2);
  float idx=floor(sprite);
  vAlpha=.8+fract(sprite)/4.9;
  vec4 cell=uUv[int(idx)];
  vUv=mix(cell.xy,cell.zw,position.xy*.5+.5);
  // nearer (lower) blossoms in front
  gl_Position=clip(P,clamp(offset.z/16.,0.,1.)*2.-1.);
}
`

const BLOSSOM_FRAG = /* glsl */ `
${QUIET}
uniform sampler2D uAtlas;
varying vec2 vUv;varying float vAlpha;
void main(){
  vec4 t=texture2D(uAtlas,vUv);
  // the atlas is uploaded premultiplied
#ifdef DEPTH_ONLY
  // only a truly opaque texel may block what is behind it
  if(t.a<.99) discard;
  gl_FragColor=t;
#else
  if(t.a<.02) discard;
  // Not faded under the text, but a bloom's darker centre or a leaf is lifted toward
  // white there, to a display luma of 0.78, so the 0.75-opacity detail line holds 4.5:1.
  vec3 c=t.rgb/max(t.a,1e-4);
  // the per-bloom variation is a lift toward white, not transparency: a pixel the
  // depth pass blocked must be covered fully, or the sky shows through as a rim
  c=mix(c,vec3(1.),(1.-vAlpha)*.6);
  float L=dot(c,vec3(.2126,.7152,.0722));
  c=mix(c,vec3(1.),quiet()*clamp((.78-L)/max(1.-L,1e-4),0.,1.));
  gl_FragColor=vec4(c*t.a,t.a);
#endif
}
`

export type Grove = {
  wood: Mesh
  blossoms: Mesh
  /** The blossoms' depth-only pass: draw it after the wood and before `blossoms`. */
  blossomDepth: Mesh
  /** `x`, `y`, `heading`: the camera; `budget`: slots that may be written this call. */
  update(s: number, t: number, x: number, y: number, heading: number, budget?: number): void
  dispose(): void
}

/**
 * `shared` carries the uniforms the grove reads from the scene: uRes, uO, uS
 * (sun, device px y down), uSoft, uRect, uF, uT, uA, uGx. They are set by the
 * scene each frame; the grove sets uSlot and uCS.
 */
export function createGrove(
  atlas: { texture: Texture; uv: Record<string, Uv> },
  shared: Record<string, IUniform>
): Grove {
  const buffers: GroveBuffers = {
    pos: new Float32Array(POOL * WV * 3),
    prev: new Float32Array(POOL * WV * 3),
    next: new Float32Array(POOL * WV * 3),
    wood: new Float32Array(POOL * WV * 4),
    offset: new Float32Array(POOL * BPT * 3),
    rotScale: new Float32Array(POOL * BPT * 2),
    sprite: new Float32Array(POOL * BPT),
    phase: new Float32Array(POOL * BPT)
  }
  const slots = new Float32Array(POOL * 3)
  const slotTree: (TreeSpec | null)[] = new Array(POOL).fill(null)
  const slotOf = new Map<TreeSpec, number>()
  const pending: TreeSpec[] = []
  const common = {
    ...shared,
    uSlot: { value: slots },
    uCS: { value: [1, 0] as [number, number] }
  }

  const woodGeo = new BufferGeometry()
  const attr = (a: Float32Array, n: number): BufferAttribute =>
    new BufferAttribute(a, n).setUsage(DynamicDrawUsage)
  const wPos = attr(buffers.pos, 3)
  const wPrev = attr(buffers.prev, 3)
  const wNext = attr(buffers.next, 3)
  const wWood = attr(buffers.wood, 4)
  woodGeo.setAttribute('position', wPos)
  woodGeo.setAttribute('aPrev', wPrev)
  woodGeo.setAttribute('aNext', wNext)
  woodGeo.setAttribute('aWood', wWood)
  const index = new Uint32Array(POOL * WI)
  for (let s = 0; s < POOL; s++) {
    let k = s * WI
    const quad = (v: number): void => {
      const b = s * WV + v
      index[k++] = b
      index[k++] = b + 1
      index[k++] = b + 2
      index[k++] = b + 1
      index[k++] = b + 3
      index[k++] = b + 2
    }
    for (let i = 0; i < TRUNK - 1; i++) quad(i * 2)
    for (let j = 0; j < SEGS; j++) quad(TRUNK * 2 + j * 4)
  }
  woodGeo.setIndex(new BufferAttribute(index, 1))
  const woodMat = new ShaderMaterial({
    uniforms: {
      ...common,
      uWood: { value: display('#1d1733') },
      uDark: { value: display('#0a0614') },
      uLight: { value: display('#5a508c') },
      uRim: { value: display('#ffc3a5') }
    },
    vertexShader: WOOD_VERT,
    fragmentShader: WOOD_FRAG,
    transparent: true,
    blending: NormalBlending,
    // the projection mirrors, so a ribbon's winding depends on its direction
    side: DoubleSide,
    depthTest: false,
    depthWrite: false
  })
  const wood = new Mesh(woodGeo, woodMat)

  const bGeo = new InstancedBufferGeometry()
  bGeo.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)
  )
  bGeo.setIndex([0, 1, 2, 0, 2, 3])
  const inst = (a: Float32Array, n: number): InstancedBufferAttribute =>
    new InstancedBufferAttribute(a, n).setUsage(DynamicDrawUsage)
  const bOff = inst(buffers.offset, 3)
  const bRot = inst(buffers.rotScale, 2)
  const bSpr = inst(buffers.sprite, 1)
  const bPh = inst(buffers.phase, 1)
  bGeo.setAttribute('offset', bOff)
  bGeo.setAttribute('rotScale', bRot)
  bGeo.setAttribute('sprite', bSpr)
  bGeo.setAttribute('phase', bPh)
  bGeo.instanceCount = POOL * BPT
  const u = atlas.uv
  const blossomU = {
    ...common,
    uAtlas: { value: atlas.texture },
    uUv: { value: [u.bloom0, u.bloom1, u.bloom2, u.leaf].map((c) => new Vector4(...c)) }
  }
  const depthMat = new ShaderMaterial({
    uniforms: blossomU,
    vertexShader: BLOSSOM_VERT,
    fragmentShader: BLOSSOM_FRAG,
    defines: { DEPTH_ONLY: '' },
    transparent: true,
    colorWrite: false,
    depthTest: true,
    depthWrite: true
  })
  const blossomMat = new ShaderMaterial({
    uniforms: blossomU,
    vertexShader: BLOSSOM_VERT,
    fragmentShader: BLOSSOM_FRAG,
    transparent: true,
    premultipliedAlpha: true,
    blending: NormalBlending,
    depthTest: true,
    depthWrite: false
  })
  const blossoms = new Mesh(bGeo, blossomMat)
  const blossomDepth = new Mesh(bGeo, depthMat)
  wood.frustumCulled = blossoms.frustumCulled = blossomDepth.frustumCulled = false

  const write = (slot: number, t: TreeSpec): void => {
    writeTree(buffers, slot, t)
    wPos.addUpdateRange(slot * WV * 3, WV * 3)
    wPrev.addUpdateRange(slot * WV * 3, WV * 3)
    wNext.addUpdateRange(slot * WV * 3, WV * 3)
    wWood.addUpdateRange(slot * WV * 4, WV * 4)
    wPos.needsUpdate = wPrev.needsUpdate = wNext.needsUpdate = wWood.needsUpdate = true
    bOff.addUpdateRange(slot * BPT * 3, BPT * 3)
    bRot.addUpdateRange(slot * BPT * 2, BPT * 2)
    bSpr.addUpdateRange(slot * BPT, BPT)
    bPh.addUpdateRange(slot * BPT, BPT)
    bOff.needsUpdate = bRot.needsUpdate = bSpr.needsUpdate = bPh.needsUpdate = true
  }

  let lastK = Number.NaN
  let cx = 0
  let cy = 0
  const byDistance = (a: TreeSpec, b: TreeSpec): number =>
    Math.hypot(b.x - cx, b.y - cy) - Math.hypot(a.x - cx, a.y - cy)

  return {
    wood,
    blossoms,
    blossomDepth,
    update: (s, _t, x, y, heading, budget = 4) => {
      cx = x
      cy = y
      const k = Math.floor(s / 3)
      if (k !== lastK) {
        // only on a segment boundary: retained() allocates
        lastK = k
        const keep = new Set(retained(s))
        for (let i = 0; i < POOL; i++) {
          const t = slotTree[i]
          if (t !== null && !keep.has(t)) {
            slotTree[i] = null
            slotOf.delete(t)
            slots[i * 3 + 2] = 0
          }
        }
        pending.length = 0
        for (const t of keep) if (!slotOf.has(t)) pending.push(t)
        // nearest last, so pop() takes it first
        pending.sort(byDistance)
      }
      let free = 0
      while (budget > 0 && pending.length > 0) {
        while (free < POOL && slotTree[free] !== null) free++
        if (free >= POOL) break
        const t = pending.pop() as TreeSpec
        write(free, t)
        slotTree[free] = t
        slotOf.set(t, free)
        slots[free * 3 + 2] = 1
        budget--
      }
      const c = Math.cos(heading)
      const sn = Math.sin(heading)
      const O = shared.uO.value as Vector2
      const S = shared.uS.value as Vector2
      const F = shared.uF.value as number
      for (let i = 0; i < POOL; i++) {
        const t = slotTree[i]
        if (t === null) continue
        // doubles, then float32: the camera-relative offset never loses precision
        const ox = t.x - x
        const oy = t.y - y
        slots[i * 3] = ox
        slots[i * 3 + 1] = oy
        // One sun side per tree, as the mockup: from the trunk's middle to its top on
        // screen, which side of it the sun is on. Per vertex it flipped mid-ribbon.
        const hm = t.height * MID_H
        const fm = Math.pow(MID_H, 1.3)
        const mx = ox + t.lean[0] * fm
        const my = oy + t.lean[1] * fm
        const tx = ox + t.lean[0]
        const ty = oy + t.lean[1]
        const km = F / hm
        const kt = F / t.height
        const msx = (-mx * sn + my * c) * km
        const msy = (mx * c + my * sn) * km
        const tsx = (-tx * sn + ty * c) * kt
        const tsy = (tx * c + ty * sn) * kt
        // n = (-d.y, d.x) for d = top - mid, as the wood shader's normal
        const side = (S.x - O.x - tsx) * -(tsy - msy) + (S.y - O.y - tsy) * (tsx - msx)
        slots[i * 3 + 2] = side >= 0 ? 1 : -1
      }
      common.uCS.value[0] = c
      common.uCS.value[1] = sn
    },
    dispose: () => {
      woodGeo.dispose()
      woodMat.dispose()
      bGeo.dispose()
      blossomMat.dispose()
      depthMat.dispose()
    }
  }
}
