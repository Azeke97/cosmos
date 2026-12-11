// Общие GLSL-функции: симплекс-шум (Ashima Arts, MIT), fbm, ridged, Worley и плотность колец.
// OCT задаётся через defines материала: 6 на десктопе, 4 на телефоне.

export const NOISE = /* glsl */ `
#ifndef OCT
#define OCT 6
#endif
vec3 mod289(vec3 x){return x-floor(x*(1./289.))*289.;}
vec4 mod289(vec4 x){return x-floor(x*(1./289.))*289.;}
vec4 permute(vec4 x){return mod289(((x*34.)+1.)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1./6.,1./3.);const vec4 D=vec4(0.,.5,1.,2.);
  vec3 i=floor(v+dot(v,C.yyy));vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz);vec3 l=1.-g;vec3 i1=min(g.xyz,l.zxy);vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx;vec3 x2=x0-i2+C.yyy;vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.,i1.z,i2.z,1.))+i.y+vec4(0.,i1.y,i2.y,1.))+i.x+vec4(0.,i1.x,i2.x,1.));
  float n_=.142857142857;vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.*floor(p*ns.z*ns.z);
  vec4 x_=floor(j*ns.z);vec4 y_=floor(j-7.*x_);
  vec4 x=x_*ns.x+ns.yyyy;vec4 y=y_*ns.x+ns.yyyy;vec4 h=1.-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy);vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.+1.;vec4 s1=floor(b1)*2.+1.;vec4 sh=-step(h,vec4(0.));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x);vec3 p1=vec3(a0.zw,h.y);vec3 p2=vec3(a1.xy,h.z);vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.);m=m*m;
  return 42.*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
float fbm(vec3 p){float f=0.,a=.5;for(int i=0;i<OCT;i++){f+=a*snoise(p);p=p*2.03+vec3(1.7,9.2,3.1);a*=.5;}return f;}
float fbm4(vec3 p){float f=0.,a=.5;for(int i=0;i<4;i++){f+=a*snoise(p);p=p*2.03+vec3(1.7,9.2,3.1);a*=.5;}return f;}
float ridged(vec3 p){float f=0.,a=.5;for(int i=0;i<OCT;i++){float n=1.-abs(snoise(p));f+=a*n*n;p=p*2.07+vec3(3.1,1.3,7.7);a*=.5;}return f;}
vec3 hash33(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.xxy+p.yxx)*p.zyx);}
float worley(vec3 p){vec3 i=floor(p),f=fract(p);float d=8.;
  for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){vec3 g=vec3(x,y,z);vec3 o=hash33(i+g);d=min(d,length(g+o-f));}
  return d;}
vec3 rotAround(vec3 v,vec3 k,float a){float c=cos(a),s=sin(a);return v*c+cross(k,v)*s+k*dot(k,v)*(1.-c);}
`;

// функции колец: нужны и в рантайме, поэтому отдельно от тяжёлого шума
export const RING = /* glsl */ `
float hash1(float n){return fract(sin(n)*43758.5453);}
float vnoise1(float x){float i=floor(x),f=fract(x);return mix(hash1(i),hash1(i+1.),f*f*(3.-2.*f));}
// плотность колец, d в радиусах планеты
float ringDensity(float d){
  if(d<1.24||d>2.42)return 0.;
  float x=(d-1.24)/1.18;
  float n=vnoise1(x*55.)*.45+vnoise1(x*170.)*.25+vnoise1(x*11.)*.5;
  float dens=smoothstep(0.,.04,x)*smoothstep(1.,.93,x)*(.25+.75*n);
  dens*=1.-.92*smoothstep(.56,.575,x)*smoothstep(.645,.63,x);
  dens*=mix(.35,1.,smoothstep(.18,.26,x));
  dens*=1.-.6*smoothstep(.88,.89,x)*smoothstep(.91,.9,x);
  return clamp(dens,0.,1.);
}
`;

// вершинный шейдер для сфер: всё освещение считаем в пространстве объекта
export const SPHERE_VERT = /* glsl */ `
uniform vec3 uLight;
varying vec3 vP;varying vec3 vLo;varying vec3 vVo;
void main(){
  vP=normalize(position);
  mat3 m=mat3(modelMatrix);
  vec4 w=modelMatrix*vec4(position,1.);
  mat3 inv=transpose(m);
  vLo=normalize(inv*uLight);
  vVo=inv*(cameraPosition-w.xyz);
  gl_Position=projectionMatrix*viewMatrix*w;
}`;

// касательные и возмущение нормали по полю высот H(p)
export const BUMP = /* glsl */ `
void tangents(vec3 p,out vec3 t1,out vec3 t2){vec3 up=abs(p.y)<.99?vec3(0,1,0):vec3(1,0,0);t1=normalize(cross(up,p));t2=cross(p,t1);}
`;
