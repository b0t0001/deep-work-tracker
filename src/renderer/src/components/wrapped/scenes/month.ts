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
 * Contrast: the scene fades its own ink toward white inside each measured text
 * line plus 2.5% W - no plate, the art itself goes quiet under the words.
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
import { TEXT_LINES, lineRects, placeRects } from '../contrast'
import { rng, warmUp } from '../sceneKitA'
import type { SceneFactory } from '../scene'

/** The reduced-motion still: after January, the drizzle running. */
const STILL_S = 5.8
const SKIP_EASE_MS = 350
/** Past this the shader is linked whether `warmUp` has said so or not. */
const COMPILE_DEADLINE_MS = 700
const SEED = 0x50d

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
uniform vec4 uRect[${TEXT_LINES.length}];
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
/** 1 on a measured text line, easing to 0 across 2.5% of the width around it. */
float quiet(){
  float pad=0.025*uRes.x,m=0.;
  for(int i=0;i<${TEXT_LINES.length};i++){
    vec4 r=uRect[i];
    vec2 o=max(max(r.xy-gl_FragCoord.xy,gl_FragCoord.xy-r.zw),0.);
    m=max(m,1.-smoothstep(0.,pad,length(o)));
  }
  return m;
}
void main(){
  vec2 p=(gl_FragCoord.xy-0.5*uRes)/uRes.y;
  p+=uShake;
  if(p.y>HOR-0.002){gl_FragColor=vec4(1.);return;}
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
  col=mix(col,vec3(1.),smoothstep(-0.25,0.3,p.y)*0.5);
  col=smoothstep(vec3(0.10),vec3(0.90),col);
  // specks: ink, drawn after the tone crush, faded by the same haze
  col=mix(col,INK,db.x*(1.-smoothstep(-0.25,0.3,p.y)*0.5));
  // the art goes quiet under the words: 0.9 of the way to white holds cobalt above 5:1
  col=mix(col,vec3(1.),0.9*quiet());
  gl_FragColor=vec4(clamp(col,0.,1.),1.);
}
`

const month: SceneFactory = (ctx) => {
  const { renderer } = ctx
  let width = Math.max(1, ctx.width)
  let height = Math.max(1, ctx.height)
  const rects = TEXT_LINES.map(() => new Vector4(-1e4, -1e4, -1e4, -1e4))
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
    uRect: { value: rects }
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

  const draw = (ms: number, state: { pond: Pond; rand: () => number }): void => {
    if (!ready && ms < COMPILE_DEADLINE_MS) return
    ready = true
    placeRects(renderer, width, height, lineRects(), rects)
    const t = ms / 1000
    advance(state.pond, t, state.rand, width / height)
    pack(state.pond, t, out)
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
    },
    dispose: () => {
      geo.dispose()
      mat.dispose()
    }
  }
}

export default month
