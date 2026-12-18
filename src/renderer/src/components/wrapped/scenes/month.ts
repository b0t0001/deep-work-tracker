/**
 * `month`: the pond. January lands as one big drop in a white pond already
 * stirring with small ones, and the rain never stops.
 *
 * The caption carries the figures, so the picture carries none and explains
 * nothing: a paper-white water surface in perspective, plain white above the
 * horizon, ink where the ripples tilt away from the light, and ink specks
 * floating on it. Eleven small drops, then January - a crater, a quarter-strength
 * shake and a front that erases the smaller ripples it passes and shoves the
 * specks outward - then a drizzle with no lull and a big drop in the near water
 * every six to nine seconds.
 *
 * The approved mockup (`pond-white-v18.html`) is the spec; the drop schedule,
 * the CPU cull and the packing are its numbers, in `@shared/wrappedScenes/month`.
 *
 * One full-screen draw. Ripples are summed as an analytic height gradient per
 * drop, only for live drops (culled on the CPU) and only where this pixel is
 * inside a drop's ring band (culled per pixel). The far field's rain rings are
 * a hashed grid with no drop list.
 *
 * Contrast: under the text (`textMask()`, a wide soft box round each line and
 * the footer controls) the ripples, rain and specks fade to the water's own
 * ground at that pixel - no plate, the art itself goes quiet under the words.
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
import {
  N,
  FRONTS,
  ZOOM_MS,
  advance,
  newPond,
  pack,
  packed,
  type Pond
} from '@shared/wrappedScenes/month'
import { TEXT_MASK_GLSL } from '../textMask'
import { rng, warmUp } from '../sceneKitA'
import type { SceneFactory } from '../scene'

/** The reduced-motion still: after January, the drizzle running. */
const STILL_S = 5.8
const SKIP_EASE_MS = 350
/** Past this the shader is linked whether `warmUp` has said so or not. */
const COMPILE_DEADLINE_MS = 700
const SEED = 0x50d
/** Reed clumps in the water: a marsh, not an open pond. */
const REEDS = 40
/** Horizon height in screen heights, as in the shader's HOR. */
const HOR = 0.28

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x))
const easeOut = (x: number): number => 1 - Math.pow(1 - clamp01(x), 3)
const smooth = (x: number): number => {
  x = clamp01(x)
  return x * x * (3 - 2 * x)
}

const VERT = /* glsl */ `
void main(){ gl_Position = vec4(position.xy, 0., 1.); }
`

const FRAG = /* glsl */ `
uniform vec2 uRes;uniform float uT;uniform float uZoom;
uniform vec4 uD[${N}];uniform vec4 uP[${N}];uniform int uN;
uniform vec4 uB[${FRONTS}];uniform int uNB;uniform vec2 uShake;
uniform vec4 uE[${N}];uniform vec4 uF[${FRONTS}];uniform float uFL[${FRONTS}];uniform int uNF;
uniform vec4 uR[${REEDS}];uniform vec2 uL[${REEDS}];
${TEXT_MASK_GLSL}
vec2 shove(vec2 q){
  vec2 d=vec2(0.);
  for(int j=0;j<${FRONTS};j++){
    if(j>=uNF)break;
    vec4 f=uF[j];vec2 v=q-f.xy;float r=max(length(v),1e-3);
    float s=max(f.z-r,0.);
    // a kick as the front passes, then coasting that slows under drag, then a slow settle
    d+=uFL[j]*v/r*0.9*exp(-r*1.1)*(0.2*smoothstep(0.,0.06,s)+1.-exp(-s*1.3))*exp(-s*0.12);
  }
  return d;
}
const vec3 PAPER=vec3(0.975);
const float HOR=0.28;
vec2 toQ(vec2 p){float k=0.55/max(HOR-p.y,0.004);return vec2(p.x*k*1.25,k*2.0)*uZoom;}
vec2 grad(vec2 q){
  vec2 g=vec2(0.);
  for(int i=0;i<${N};i++){
    if(i>=uN)break;
    vec4 d=uD[i],pp=uP[i];
    vec2 v=q-d.xy;float r=length(v),x=r-d.z;
    if(abs(x)>pp.w)continue;
    float m=1.;
    for(int j=0;j<${FRONTS};j++){
      if(j>=uNF)break;
      if(uE[i][j]>0.5){vec4 f=uF[j];m*=smoothstep(f.z-f.w,f.z+f.w,length(q-f.xy));}
    }
    if(m<0.002)continue;
    float G=exp(-x*x*pp.x),s=sin(pp.y*x),c=cos(pp.y*x),inv=1./(1.+pp.z*r);
    g+=m*(d.w*G*inv*(pp.y*c-2.*x*pp.x*s)-d.w*s*G*pp.z*inv*inv)*v/max(r,1e-4);
  }
  for(int i=0;i<${FRONTS};i++){
    if(i>=uNB)break;
    vec4 b=uB[i];vec2 v=q-b.xy;float r2=dot(v,v);
    g+=b.z*2.*b.w*exp(-r2*b.w)*v;
  }
  return g;
}
const vec3 INK=vec3(0.086,0.094,0.110);
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec2 debris(vec2 q,vec2 gr){
  vec2 g=q*6.0,cell=floor(g);float a=0.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    vec2 id=cell+vec2(float(i),float(j));
    if(hash(id)<0.55)continue;
    vec2 pt=id+0.5+0.32*vec2(sin(uT*(0.15+0.2*hash(id+2.))+6.28*hash(id+5.)),
                             cos(uT*(0.12+0.2*hash(id+4.))+6.28*hash(id+6.)));
    float r=0.03+0.04*hash(id+1.9),ang=6.28*hash(id+9.1)+4.0*(gr.x-gr.y);
    vec2 o=g-pt;o=vec2(cos(ang)*o.x+sin(ang)*o.y,-sin(ang)*o.x+cos(ang)*o.y)*vec2(0.55,1.0);
    a=max(a,smoothstep(r,r*0.4,length(o))*(0.55+0.45*hash(id+8.3)));
  }
  return vec2(a,0.);
}
// Reed clumps standing in the water: ink blades, a cattail on some, and a
// faint broken reflection under each. A clump is a point on the water plane
// (q), so it rides the opening zoom with the pond.
float blade(float d,float ww,float px){
  // a tapering stroke, antialiased down to a hairline tip
  return min(1.,2.*ww/px)*clamp((max(ww,0.5*px)-d)/px+0.5,0.,1.);
}
float reeds(vec2 p,vec2 pg){
  float a=0.,px=1./uRes.y;
  for(int i=0;i<${REEDS};i++){
    vec4 r=uR[i];
    float sy=1.1*uZoom/r.y;
    vec2 b=vec2(r.x*sy/(0.6875*uZoom),HOR-sy);
    float h=sy*r.w;
    if(p.y>b.y+h*1.05||p.y<b.y-h*0.6||abs(p.x-b.x)>h*1.5)continue;
    float w=0.011*h;
    // a clump near the words steps back as one piece rather than being cut
    vec2 m0=(b+vec2(0.,h*0.5))*uRes.y/uRes+0.5,m1=(b+vec2(0.,h))*uRes.y/uRes+0.5;
    // blades fan out and swing, so look across the whole reach of the tips
    vec2 sp=vec2(h*0.7,0.)*uRes.y/uRes;
    float mk=max(max(texture2D(uTextMask,m0).a,texture2D(uTextMask,m1).a),
                 max(texture2D(uTextMask,m1-sp).a,texture2D(uTextMask,m1+sp).a));
    float quiet=1.-0.9*mk;
    float ca=0.;
    // Wind from the left in slow gusts that travel across the marsh, and the
    // rain: the water's tilt at the clump's foot pushes it, so a ripple
    // passing through (January's front most of all) rocks the whole clump.
    // uL is the clump's sway, two soft springs run on the CPU (see sway()),
    // so a gust or a passing ripple bends it and it swings back slowly.
    vec2 L=uL[i];
    for(int j=0;j<9;j++){
      float fj=float(j);
      float hj=h*(0.45+0.55*hash(vec2(r.z,fj)));
      float ox=(hash(vec2(fj,r.z))-0.5)*0.22*h;
      // each blade stands at its own angle, and the taller ones ride the
      // slower spring, so a clump never moves as one board
      float rest=(hash(vec2(r.z+fj,3.1))-0.5)*1.7;
      float k=hash(vec2(fj,r.z+7.));
      float lean=mix(L.y,L.x,k)+0.07*sin(uT*0.7+fj*1.3+r.z);
      float t=(p.y-b.y)/hj;
      if(t>=0.&&t<=1.){
        float x=b.x+ox+rest*hj*t*0.4+lean*hj*pow(t,1.7)*0.8;
        ca=max(ca,blade(abs(p.x-x),w*(1.-t),px));
      }else if(t<0.&&t>-0.6){
        // the reflection, broken into the same horizontal dashes as the water
        float tt=-t;
        float x=b.x+ox+rest*hj*tt*0.4+lean*hj*pow(tt,1.7)*0.8+sin(p.y*140.+uT*1.3+r.z)*1.2*w+clamp(pg.x,-1.,1.)*0.012*h;
        float dash=step(0.35,hash(vec2(floor(p.y/(2.5*px)),r.z+fj)));
        ca=max(ca,0.28*(1.-tt/0.6)*dash*blade(abs(p.x-x),w*(1.-tt),px));
      }
      if(j==0&&hash(vec2(r.z,9.))>0.45){
        vec2 c=vec2(b.x+ox+rest*hj*0.34+lean*hj*0.59,b.y+hj*0.84);
        vec2 o=(p-c)/vec2(w*1.5+0.6*px,hj*0.085);
        ca=max(ca,smoothstep(1.,0.55,dot(o,o)));
      }
    }
    // a dimmed clump also clears the letters themselves; at a tenth of its
    // ink the cut cannot be seen, and an undimmed clump is never cut
    a=max(a,ca*quiet*(1.-(1.-quiet)*textMask()));
  }
  return a;
}
// The far shore: grass on the horizon in uneven clumps with gaps between,
// tapering spikes that lean, and a faint broken reflection under the line.
float shore(vec2 p){
  float px=1./uRes.y,y=abs(p.y-HOR);
  float c=p.x*230.,id=floor(c);
  float clump=0.5+0.3*sin(id*0.041)+0.25*sin(id*0.117+1.)+0.2*sin(id*0.29+4.);
  float tall=(0.003+0.02*smoothstep(0.35,1.1,clump))*(0.4+0.6*hash(vec2(id,1.)));
  if(clump<0.32||hash(vec2(id,5.))<0.25)return 0.;
  if(p.y<HOR){tall*=0.45;if(hash(vec2(floor(y/(2.*px)),id))<0.4)return 0.;}
  if(y>tall)return 0.;
  float k=y/tall;
  float tip=(fract(c)-0.5-(hash(vec2(id,2.))-0.5)*1.6*k*k)/230.;
  return blade(abs(tip),0.55*(1.-k)/230.,px)*(p.y<HOR?0.35:1.);
}
void main(){
  vec2 p=(gl_FragCoord.xy-0.5*uRes)/uRes.y;
  p+=uShake;
  const vec3 FAR=vec3(0.55,0.56,0.58);
  if(p.y>HOR-0.002){
    vec3 c=mix(vec3(1.),FAR,shore(p));
    gl_FragColor=vec4(mix(c,vec3(1.),textMask()),1.);
    return;
  }
  vec2 q=toQ(p);
  vec2 gr=grad(q);
  vec3 n=normalize(vec3(-gr,1.));
  vec3 col=PAPER;
  float sl=-0.35*n.x+0.85*n.y;
  col=mix(col,INK,clamp(-sl*2.8,0.,0.96));
  col=mix(col,vec3(1.),clamp(sl*0.9,0.,0.6));
  col+=pow(max(0.,dot(n,normalize(vec3(-0.3,0.5,1.)))),180.)*0.25;
  vec2 db=debris(q-gr*0.08-shove(q),gr);
  // distant rain, cheap: one hashed cell per pixel, a tiny ring that comes and goes, far field only
  float far=smoothstep(-0.15,0.22,p.y);
  if(far>0.){
    vec2 rg=q*9.,rid=floor(rg);float rh=hash(rid),per=0.5+0.9*rh,cy=floor(uT/per+rh*7.),age=fract(uT/per+rh*7.)*per;
    vec2 rc=rid+0.25+0.5*vec2(hash(rid+cy),hash(rid+cy+3.1));
    col=mix(col,INK,0.75*far*smoothstep(0.07,0.0,abs(length(rg-rc)-age*0.9))*exp(-age*4.));
  }
  float haze=smoothstep(-0.25,0.3,p.y)*0.5;
  col=mix(col,vec3(1.),haze);
  col=smoothstep(vec3(0.10),vec3(0.90),col);
  // the still water at this pixel: what the art fades to under the words
  vec3 ground=smoothstep(vec3(0.10),vec3(0.90),mix(PAPER,vec3(1.),haze));
  // specks: ink, drawn after the tone crush, faded by the same haze
  col=mix(col,INK,db.x*(1.-haze));
  col=mix(col,INK,reeds(p,gr)*(1.-haze*0.6));
  col=mix(col,FAR,shore(p));
  col=mix(col,ground,textMask());
  gl_FragColor=vec4(clamp(col,0.,1.),1.);
}
`

const month: SceneFactory = (ctx) => {
  const { renderer } = ctx
  let width = Math.max(1, ctx.width)
  let height = Math.max(1, ctx.height)
  const out = packed()
  const uniforms = {
    uRes: { value: new Vector2() },
    uT: { value: 0 },
    uZoom: { value: 2.6 },
    uD: { value: out.d },
    uP: { value: out.p },
    uN: { value: 0 },
    uB: { value: out.b },
    uNB: { value: 0 },
    uShake: { value: new Vector2() },
    uE: { value: out.e },
    uF: { value: out.f },
    uFL: { value: out.fl },
    uNF: { value: 0 },
    uR: { value: Array.from({ length: REEDS }, () => new Vector4()) },
    uL: { value: Array.from({ length: REEDS }, () => new Vector2()) },
    ...ctx.textMask
  }
  const geo = new PlaneGeometry(2, 2)
  const mat = new ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    depthTest: false,
    depthWrite: false
  })
  const quad = new Mesh(geo, mat)
  quad.frustumCulled = false
  const scene = new Scene()
  scene.add(quad)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

  const layout = (): void => {
    const ratio = renderer.getPixelRatio()
    uniforms.uRes.value.set(Math.round(width * ratio), Math.round(height * ratio))
  }
  layout()

  let ready = false
  const done = (): void => {
    ready = true
  }
  warmUp(renderer, [[scene, camera]]).then(done, done)

  const fresh = (): { pond: Pond; rand: () => number } => {
    const rand = rng(SEED + ctx.year)
    return { pond: newPond(rand, width / height), rand }
  }
  let live = fresh()

  // Clumps placed on screen at the settled zoom, most of them small and far,
  // the few near ones out at the sides, then stored on the water plane.
  const placeReeds = (): void => {
    const rand = rng(SEED * 7 + ctx.year)
    const half = width / height / 2
    uniforms.uR.value.forEach((v) => {
      const u = rand()
      const y = HOR - 0.03 - 0.72 * u * u
      const near = y < -0.15
      let x = (rand() * 2 - 1) * half * 1.05
      if (near) x = Math.sign(x || 1) * half * (0.55 + 0.5 * rand())
      const sy = HOR - y
      v.set((x * 0.6875) / sy, 1.1 / sy, rand() * 100, 0.38 + 0.4 * rand())
    })
  }
  placeReeds()

  // The reeds' sway: per clump, two damped springs (a slow one for the tall
  // stems, a quicker one for the short) pulled toward the wind and kicked by
  // each ripple front as it reaches the clump. Lightly damped, so a reed
  // swings past rest and settles over a few seconds instead of snapping back.
  const SWAY_DT = 1 / 120
  const SPRINGS: [number, number][] = [
    [1.1, 0.1],
    [1.7, 0.14]
  ]
  const sway = new Float32Array(REEDS * 4) // a1, v1, a2, v2
  let swayT = 0
  const wind = (t: number, x: number): number =>
    0.28 +
    0.3 * Math.sin(t * 0.37 - x * 0.9 + 0.8 * Math.sin(t * 0.11)) +
    0.12 * Math.sin(t * 0.83 - x * 1.7 + 2.1)
  const front = (b: number): number => (b > 0.5 ? 0.34 + 0.12 * b : 0.4)
  const kick = (b: number): number => (b >= 1 ? 1.6 : b > 0.5 ? 1.0 : b === 0 ? 0.35 : 0.12)
  const stepSway = (t0: number, t1: number, drops: Float32Array): void => {
    const R = uniforms.uR.value
    for (let i = 0; i < REEDS; i++) {
      const qx = R[i].x
      const qy = R[i].y
      const sx = (qx * 1.1) / (qy * 0.6875) // screen x, for the gust's travel
      // ripple fronts crossing the clump this frame
      let imp = 0
      for (let d = 0; d < drops.length; d += 4) {
        const s0 = drops[d + 2]
        if (s0 < 0 || s0 > t1) continue
        const b = drops[d + 3]
        const dx = qx - drops[d]
        const dist = Math.hypot(dx, qy - drops[d + 1])
        const v = front(b)
        if (v * (t0 - s0) < dist && v * (t1 - s0) >= dist) {
          imp += (Math.sign(dx || 1) * kick(b)) / (1 + dist * 1.5)
        }
      }
      for (let k = 0; k < 2; k++) {
        const o = i * 4 + k * 2
        sway[o + 1] += imp * (k === 0 ? 0.8 : 1.2)
      }
      for (let t = t0; t < t1; t += SWAY_DT) {
        const target = wind(t, sx)
        for (let k = 0; k < 2; k++) {
          const [w, z] = SPRINGS[k]
          const o = i * 4 + k * 2
          const acc = -w * w * (sway[o] - target) - 2 * z * w * sway[o + 1]
          sway[o + 1] += acc * SWAY_DT
          sway[o] = Math.max(-1.4, Math.min(1.4, sway[o] + sway[o + 1] * SWAY_DT))
        }
      }
      uniforms.uL.value[i].set(sway[i * 4], sway[i * 4 + 2])
    }
  }
  const advanceSway = (t: number, drops: Float32Array): void => {
    if (t < swayT) {
      sway.fill(0)
      swayT = 0
    }
    // a long gap (a hidden window) is caught up in whole, capped at 10 s
    if (t - swayT > 10) swayT = t - 10
    if (t > swayT) stepSway(swayT, t, drops)
    swayT = t
  }

  const draw = (ms: number, state: { pond: Pond; rand: () => number }): void => {
    if (!ready && ms < COMPILE_DEADLINE_MS) return
    ready = true
    const t = ms / 1000
    advance(state.pond, t, state.rand, width / height)
    pack(state.pond, t, out)
    advanceSway(t, state.pond.drops)
    uniforms.uT.value = t
    uniforms.uZoom.value = 2.6 - 1.6 * smooth(ms / ZOOM_MS)
    uniforms.uN.value = out.n
    uniforms.uNB.value = out.nb
    uniforms.uNF.value = out.nf
    uniforms.uShake.value.set(out.shake[0], out.shake[1])
    renderer.render(scene, camera)
  }

  let skipFrom: number | null = null
  let skipNeed = 0
  let lastT = 0

  return {
    introMs: ZOOM_MS,
    frame: (t) => {
      lastT = t
      // A skip eases the remainder of the zoom in rather than cutting to it.
      const offset = skipFrom === null ? 0 : skipNeed * easeOut((t - skipFrom) / SKIP_EASE_MS)
      draw(t + offset, live)
    },
    still: () => {
      live = fresh()
      sway.fill(0)
      swayT = 0
      draw(STILL_S * 1000, live)
    },
    skipIntro: () => {
      if (skipFrom !== null) return
      skipFrom = lastT
      skipNeed = Math.max(0, ZOOM_MS - lastT)
    },
    resize: (w, h) => {
      width = Math.max(1, w)
      height = Math.max(1, h)
      layout()
      placeReeds()
    },
    dispose: () => {
      geo.dispose()
      mat.dispose()
    }
  }
}

export default month
