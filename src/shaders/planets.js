// Шейдеры планет в две части.
// 1) BAKE: тяжёлый процедурный расчёт поверхности. Выполняется один раз при загрузке
//    и записывается в равнопромежуточные текстуры:
//      A.rgb = sqrt(альбедо), A.a = маска 1;  B.rgb = нормаль*0.5+0.5, B.a = маска 2.
// 2) RUNTIME: каждый кадр только читает текстуры и считает свет. Это в десятки раз дешевле.
import { NOISE, BUMP, RING } from './noise.js';

const BAKE_UNI = /* glsl */ `uniform float uSeed;uniform vec3 uC1,uC2,uC3,uC4,uC5;uniform vec3 uStorm;uniform float uBands,uStormSize,uContrast;varying vec2 vUv;`;

// --- поверхности по реальным картам (Solar System Scope, CC BY 4.0) ------------
// Карта даёт форму материков, кратеры, полосы; палитра планеты её перекрашивает,
// а рельеф для освещения берётся из яркости карты.
const MAP_HEAD = /* glsl */ `
uniform sampler2D uMap,uMap2;uniform vec4 uXf;uniform float uMix;uniform mat3 uLandM;
vec2 muv(vec3 p){
  vec2 uv=vec2(atan(p.z,p.x)*.15915494+.5,asin(clamp(p.y,-1.,1.))*.31830989+.5);
  if(uXf.x>.5)uv.x=1.-uv.x;
  if(uXf.y>.5)uv.y=1.-uv.y;
  uv.x=fract(uv.x+uXf.z);
  return uv;
}
vec3 mraw(sampler2D t,vec3 p){return textureGrad(t,muv(p),dFdx(vUv),dFdy(vUv)).rgb;}
vec3 mtex(sampler2D t,vec3 p){return pow(mraw(t,p),vec3(2.2));}
float mlum(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
vec3 mnormal(vec3 p,float k){
  vec3 t1,t2;tangents(p,t1,t2);float e=.0032;
  float h=mlum(mraw(uMap,p)),hx=mlum(mraw(uMap,normalize(p+t1*e))),hy=mlum(mraw(uMap,normalize(p+t2*e)));
  return normalize(p-(t1*(hx-h)+t2*(hy-h))/e*k);
}
vec3 ramp(float x){x=clamp(x,0.,1.)*3.;return x<1.?mix(uC1,uC2,x):x<2.?mix(uC2,uC3,x-1.):mix(uC3,uC4,x-2.);}
`;
const SURF_MAP = {
  terra: /* glsl */ `
void surface(vec3 p,out vec3 alb,out vec3 n,out float m1,out float m2){
  vec3 raw=mraw(uMap,p),c=pow(raw,vec3(2.2));
  float ocean=smoothstep(.12,.25,raw.b-raw.r);
  float shelf=smoothstep(.25,.36,raw.g)*ocean;
  vec3 land=max(uLandM*c,0.);
  float deep=smoothstep(-.5,.6,fbm4(p*2.3+uSeed));
  vec3 oc=mix(uC1*.35,uC1*.8,deep);
  oc=mix(oc,uC5,shelf*.7);
  float lat=abs(p.y);float seaIce=smoothstep(.86,.92,lat+fbm4(p*6.)*.05)*ocean;
  oc=mix(oc,vec3(.85,.9,.95),seaIce);
  alb=mix(land,oc,ocean);
  n=mnormal(p,.0035*(1.-ocean));
  m1=ocean*(1.-seaIce);
  float city=mlum(mtex(uMap2,p));
  m2=clamp(city*2.2,0.,1.)*(1.-ocean);
}`,
  clouds: /* glsl */ `
void surface(vec3 p,out vec3 alb,out vec3 n,out float m1,out float m2){
  float d=smoothstep(.04,.75,mlum(mtex(uMap,p)));
  alb=vec3(d);n=p;m1=d;m2=0.;
}`,
  gas: /* glsl */ `
void surface(vec3 p,out vec3 alb,out vec3 n,out float m1,out float m2){
  vec3 c=mtex(uMap,p);
  float l=mlum(c);
  vec3 r=ramp(smoothstep(.06,.75,l))*(.55+.9*l);
  alb=mix(c,r,uMix);n=p;m1=0.;m2=0.;
}`,
  desert: /* glsl */ `
void surface(vec3 p,out vec3 alb,out vec3 n,out float m1,out float m2){
  vec3 c=mtex(uMap,p);float l=mlum(c);
  alb=mix(c,ramp(smoothstep(.02,.45,l)),uMix);
  n=mnormal(p,.012);m1=0.;m2=0.;
}`,
  lava: /* glsl */ `
void surface(vec3 p,out vec3 alb,out vec3 n,out float m1,out float m2){
  vec3 c=mtex(uMap,p);float l=mlum(c);
  alb=mix(uC1,uC2,smoothstep(.02,.45,l))*(.7+.6*smoothstep(.0,.5,l));
  n=mnormal(p,.01);
  m1=smoothstep(.06,.015,l)*smoothstep(.3,.6,fbm4(p*4.+uSeed)+.3);
  m2=smoothstep(.62,.9,ridged(p*3.6+uSeed*2.))*smoothstep(.25,.05,l);
}`,
  frozen: /* glsl */ `
void surface(vec3 p,out vec3 alb,out vec3 n,out float m1,out float m2){
  vec3 c=mtex(uMap,p);float l=mlum(c);
  alb=mix(c,ramp(smoothstep(.02,.6,l))*(.6+.8*l),uMix);
  n=mnormal(p,.009);m1=0.;m2=0.;
}`,
  sun: /* glsl */ `
void surface(vec3 p,out vec3 alb,out vec3 n,out float m1,out float m2){
  vec3 c=mtex(uMap,p);float l=mlum(c);
  alb=mix(vec3(.9,.22,.03),vec3(1.,.78,.4),smoothstep(.15,.8,l))*(.5+.7*l);
  n=p;m1=0.;m2=0.;
}`,
};

// --- поверхности (запекание) ---------------------------------------------
const SURF = {
  terra: /* glsl */ `
float H(vec3 p){return fbm(p*1.45+uSeed)*.75+ridged(p*3.2+uSeed*1.3)*.32-.18;}
void surface(vec3 p,out vec3 alb,out vec3 n,out float m1,out float m2){
  float h=H(p);
  float land=smoothstep(-.005,.01,h);
  vec3 t1,t2;tangents(p,t1,t2);float e=.0025;
  float hx=H(normalize(p+t1*e)),hy=H(normalize(p+t2*e));
  n=normalize(p-(t1*(hx-h)+t2*(hy-h))/e*.045*land);
  float lat=abs(p.y);float tN=fbm4(p*6.+uSeed*3.);
  float desert=smoothstep(.15,.45,1.-abs(lat-.3)*3.2+tN*.5)*smoothstep(.25,.0,h-.08);
  vec3 lc=mix(uC2,uC3,desert);
  lc=mix(lc,uC4,smoothstep(.14,.32,h));
  float snow=clamp(smoothstep(.36,.46,h+tN*.05)+smoothstep(.72,.8,lat+tN*.08),0.,1.);
  lc=mix(lc,vec3(.92,.95,1.),snow);
  vec3 oc=mix(uC1*.45,uC1,smoothstep(-.45,0.,h));
  oc=mix(oc,uC5,smoothstep(-.06,0.,h)*.6);
  float seaIce=smoothstep(.8,.86,lat+tN*.06);
  oc=mix(oc,vec3(.9,.95,1.),seaIce);
  alb=mix(oc,lc,land);
  m1=(1.-land)*(1.-seaIce);
  float city=pow(clamp(snoise(p*48.+uSeed)*.5+.5,0.,1.),7.)*smoothstep(.1,.45,fbm4(p*5.+uSeed*2.)+.3);
  m2=city*land*(1.-snow)*(1.-desert*.7);
}`,
  clouds: /* glsl */ `
void surface(vec3 p,out vec3 alb,out vec3 n,out float m1,out float m2){
  vec3 q=p+.25*vec3(fbm4(p*3.+uSeed),fbm4(p*3.+uSeed+4.),0.);
  float d=smoothstep(.05,.5,fbm(q*2.6+uSeed*5.)+.15);
  d*=1.-smoothstep(.85,.97,abs(p.y))*.5;
  alb=vec3(d);n=p;m1=d;m2=0.;
}`,
  gas: /* glsl */ `
void surface(vec3 p,out vec3 alb,out vec3 n,out float m1,out float m2){
  vec3 sc=normalize(uStorm);float sd=distance(p,sc);
  float sw=smoothstep(uStormSize*2.2,0.,sd);
  vec3 q=rotAround(p,sc,sw*sw*7.);
  float w1=fbm(vec3(q.x*2.,q.y*11.,q.z*2.)+uSeed);
  float w2=fbm4(q*vec3(5.,26.,5.)+w1*1.5);
  float band=q.y*uBands+w1*1.15+w2*.25;
  float b1=sin(band*3.1416)*.5+.5,b2=sin(band*7.3+1.3)*.5+.5,b3=sin(band*1.7+.4)*.5+.5;
  vec3 col=mix(uC1,uC2,b1);
  col=mix(col,uC3,b2*.55*uContrast);
  col=mix(col,uC4,smoothstep(.55,.95,b3)*.6);
  col+=(w2*.12)*uContrast;
  float storm=smoothstep(uStormSize,uStormSize*.4,sd);
  float swirl=sin(atan(dot(cross(sc,p),vec3(0,1,0)),dot(p-sc,vec3(0,1,0)))*3.+sd*60.)*.5+.5;
  col=mix(col,uC5*(.85+.3*swirl),storm*.9);
  col=mix(col,uC5*1.25,smoothstep(uStormSize*1.15,uStormSize,sd)*smoothstep(uStormSize*.85,uStormSize,sd)*.4);
  alb=col;n=p;m1=0.;m2=0.;
}`,
  lava: /* glsl */ `
float H(vec3 p){return fbm(p*2.2+uSeed);}
void surface(vec3 p,out vec3 alb,out vec3 n,out float m1,out float m2){
  float h=H(p);float cr=ridged(p*3.6+uSeed*2.);
  vec3 t1,t2;tangents(p,t1,t2);float e=.003;
  n=normalize(p-(t1*(H(normalize(p+t1*e))-h)+t2*(H(normalize(p+t2*e))-h))/e*.06);
  alb=mix(uC1,uC2,clamp(smoothstep(-.4,.5,h)+fbm4(p*14.)*.25,0.,1.));
  m1=smoothstep(-.2,-.32,h);
  m2=smoothstep(.62,.9,cr);
}`,
  desert: /* glsl */ `
float H(vec3 p){
  float h=fbm(p*1.8+uSeed)*.6;
  float c1=worley(p*5.+uSeed);
  h-=(1.-smoothstep(0.,.32,c1))*.35;h+=smoothstep(.24,.32,c1)*smoothstep(.42,.32,c1)*.18;
  float c2=worley(p*13.+uSeed*2.);
  h-=(1.-smoothstep(0.,.28,c2))*.12;h+=smoothstep(.22,.28,c2)*smoothstep(.36,.28,c2)*.06;
  return h;
}
void surface(vec3 p,out vec3 alb,out vec3 n,out float m1,out float m2){
  float h=H(p);
  vec3 t1,t2;tangents(p,t1,t2);float e=.0025;
  n=normalize(p-(t1*(H(normalize(p+t1*e))-h)+t2*(H(normalize(p+t2*e))-h))/e*.035);
  float tN=fbm4(p*7.+uSeed);
  vec3 col=mix(uC1,uC2,smoothstep(-.5,.3,h+tN*.2));
  col=mix(col,uC3,smoothstep(.15,.5,tN+h*.5)*.7);
  col=mix(col,uC4,smoothstep(.1,-.35,h)*.6);
  col=mix(col,vec3(.95,.93,.9),smoothstep(.86,.92,abs(p.y)+tN*.05)*uC5.x);
  alb=col;m1=0.;m2=0.;
}`,
  frozen: /* glsl */ `
void surface(vec3 p,out vec3 alb,out vec3 n,out float m1,out float m2){
  float base=fbm(p*2.+uSeed);
  vec3 col=mix(uC1,uC2,smoothstep(-.4,.5,base));
  float l1=smoothstep(.965,.995,1.-abs(snoise(p*3.+uSeed)));
  float l2=smoothstep(.975,.998,1.-abs(snoise(p*7.+uSeed*2.)));
  float l3=smoothstep(.985,.999,1.-abs(snoise(p*16.+uSeed*3.)));
  col=mix(col,uC3,clamp(l1*.9+l2*.7+l3*.5,0.,1.));
  col=mix(col,uC4,smoothstep(.2,.6,fbm4(p*9.+uSeed))*.35);
  alb=col;n=p;m1=0.;m2=0.;
}`,
  // Фотосфера как на снимках солнечных обсерваторий: в текстуре только яркость.
  // Мелкая грануляция низкого контраста, едва заметная супергрануляция, несколько групп пятен
  // (тень и полутень) в поясах средних широт и светлые факелы вокруг них. Цвет и потемнение
  // к краю считаются при отрисовке.
  sun: /* glsl */ `
void surface(vec3 p,out vec3 alb,out vec3 n,out float m1,out float m2){
  vec3 q=p+fbm4(p*9.+uSeed)*.035;
  float gran=1.-smoothstep(.08,.85,worley(q*30.+uSeed));
  float fine=1.-smoothstep(.1,.9,worley(q*71.+uSeed*2.));
  float sup=fbm4(p*5.+uSeed*3.);
  float I=.8+gran*.13+fine*.04+sup*.05;
  float band=smoothstep(.08,.2,abs(p.y))*smoothstep(.55,.35,abs(p.y));
  float s=fbm(p*2.6+vec3(4.,0.,1.)+uSeed)+fbm4(p*11.+uSeed)*.12;
  float pen=smoothstep(.34,.4,s)*band,umb=smoothstep(.43,.47,s)*band;
  float fac=smoothstep(.18,.3,s)*(1.-pen)*band;
  I=I*(1.+fac*.06)*(1.-pen*.42)*(1.-umb*.6);
  alb=vec3(I);
  n=p;m1=0.;m2=0.;
}`,
};

export const BAKE_VERT = /* glsl */ `varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`;
export const bakeFrag = (type, hasMap) => NOISE + BUMP + BAKE_UNI + (hasMap ? MAP_HEAD + SURF_MAP[type] : SURF[type]) + /* glsl */ `
void main(){
  float lon=(vUv.x-.5)*6.2831853,lat=(vUv.y-.5)*3.1415927;
  vec3 p=vec3(cos(lat)*cos(lon),sin(lat),cos(lat)*sin(lon));
  vec3 alb,n;float m1,m2;
  surface(p,alb,n,m1,m2);
#if PASS==0
  gl_FragColor=vec4(sqrt(clamp(alb,0.,1.)),m1);
#else
  gl_FragColor=vec4(n*.5+.5,m2);
#endif
}`;

// --- рендер каждый кадр ---------------------------------------------------
const RT_HEAD = RING + /* glsl */ `
uniform sampler2D uA,uB,uCl,uRT;uniform float uTime,uRing,uCloudOff;uniform vec3 uAtm,uC3,uC4;
varying vec3 vP;varying vec3 vLo;varying vec3 vVo;
vec4 sph(sampler2D t,vec3 p){
  vec2 uv=vec2(atan(p.z,p.x)*.15915494+.5,asin(clamp(p.y,-1.,1.))*.31830989+.5);
  vec2 u2=vec2(fract(uv.x+.5),uv.y);
  vec2 dx=dFdx(uv),dy=dFdy(uv),dx2=dFdx(u2),dy2=dFdy(u2);
  if(abs(dx2.x)<abs(dx.x))dx.x=dx2.x;
  if(abs(dy2.x)<abs(dy.x))dy.x=dy2.x;
  return textureGrad(t,uv,dx,dy);
}
vec3 rotY(vec3 v,float a){float c=cos(a),s=sin(a);return vec3(c*v.x+s*v.z,v.y,-s*v.x+c*v.z);}
vec3 lightRim(vec3 col,vec3 n,vec3 L,vec3 V,float k){
  float fres=pow(1.-max(dot(n,V),0.),3.);
  return col+uAtm*fres*smoothstep(-.25,.6,dot(n,L))*k;
}`;

export const RUNTIME_FRAG = RT_HEAD + /* glsl */ `
void main(){
  vec3 p=normalize(vP),L=normalize(vLo),V=normalize(vVo);
  vec4 A=sph(uA,p);vec3 alb=A.rgb*A.rgb;
#ifdef NEEDS_B
  vec4 B=sph(uB,p);vec3 n=normalize(B.rgb*2.-1.);
#else
  vec4 B=vec4(0.);vec3 n=p;
#endif
  float dif=max(dot(n,L),0.);
  vec3 col=vec3(0.);
#if defined(T_TERRA)
  float cl=sph(uCl,rotY(normalize(p+L*.012),uCloudOff)).a;
  float lit=smoothstep(-.08,.25,dot(p,L));
  vec3 day=alb*dif*(1.-cl*.55)*1.5;
  vec3 hv=normalize(L+V);
  float spec=pow(max(dot(p,hv),0.),90.)*A.a*lit;
  day+=vec3(1.,.92,.8)*spec*2.5+vec3(.4,.6,1.)*pow(max(dot(p,hv),0.),12.)*A.a*.12*lit;
  day+=vec3(1.,.35,.1)*smoothstep(.2,0.,abs(dot(p,L)))*.05;
  vec3 night=vec3(1.,.62,.28)*B.a*6.*smoothstep(.12,-.2,dot(p,L));
  col=day+night+alb*.006;
  col=lightRim(col,p,L,V,1.3);
#elif defined(T_GAS)
  float sh=1.;
  if(uRing>.5&&abs(L.y)>.001){float tt=-p.y/L.y;if(tt>0.){vec3 hit=p+L*tt;float rr=length(hit.xz);
#ifdef RING_TEX
    sh=1.-textureLod(uRT,vec2((rr-1.24)/1.09,.5),0.).a*step(1.24,rr)*step(rr,2.33)*.9;
#else
    sh=1.-ringDensity(rr)*.85;
#endif
  }}
  float limb=mix(.45,1.,pow(max(dot(p,V),0.),.45));
  col=alb*dif*limb*sh*1.7;
  col=lightRim(col,p,L,V,.9);
#elif defined(T_LAVA)
  float pulse=.75+.25*sin(uTime*1.3+p.x*9.+p.y*7.);
  vec3 glow=uC3*B.a*B.a*7.*pulse+uC4*A.a*4.5*(.8+.2*sin(uTime*.7+p.z*11.));
  col=alb*dif*(1.-A.a)*1.6+glow+alb*.02;
  col=lightRim(col,p,L,V,.8);
#elif defined(T_DESERT)
  col=alb*dif*2.+alb*.008;
  col=lightRim(col,p,L,V,.9);
#elif defined(T_FROZEN)
  vec3 hv=normalize(L+V);
  col=alb*dif*1.15+vec3(.8,.9,1.)*pow(max(dot(p,hv),0.),40.)*.12;
  col=lightRim(col,p,L,V,.6);
#elif defined(T_SUN)
  // две запечённые копии смешиваются со сдвигом: гранулы медленно «кипят»
  vec3 a2=sph(uA,rotY(p,.7)).rgb;a2*=a2;
  float I=mix(alb.r,a2.r,.5+.5*sin(uTime*.35));
  // потемнение к краю (закон Эддингтона) и покраснение лимба: так выглядит настоящая звезда
  float mu=max(dot(p,V),0.);
  float limb=1.-.6*(1.-mu)-.25*(1.-mu)*(1.-mu);
  vec3 tint=mix(vec3(1.,.22,.03),vec3(1.,.58,.2),pow(mu,.5));
  col=tint*I*limb*1.2;
#endif
  gl_FragColor=vec4(col,1.);
}`;

export const CLOUDS_FRAG = RT_HEAD + /* glsl */ `
void main(){
  vec3 p=normalize(vP),L=normalize(vLo),V=normalize(vVo);
  float d=sph(uA,p).a;
  float dif=smoothstep(-.15,.6,dot(p,L));
  vec3 col=mix(vec3(.55,.32,.25),vec3(1.),smoothstep(0.,.35,dot(p,L)))*dif*1.15;
  gl_FragColor=vec4(col,d*.85*pow(max(dot(p,V),0.),.35));
}`;
