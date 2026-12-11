// Галактика, звёздный фон с Млечным путём, далёкие туманности, пояс астероидов, гиперпрыжок.
import * as THREE from 'three';
import { NOISE } from '../shaders/noise.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const ADD = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
const POINT_FRAG = /* glsl */ `varying vec3 vC;varying float vA;
void main(){float d=length(gl_PointCoord-.5);float s=pow(smoothstep(.5,0.,d),1.8);gl_FragColor=vec4(vC*s*vA,1.);}`;

// Диск галактики: считается один раз при загрузке в текстуру. Яркое ядро, экспоненциальный диск,
// два логарифмических рукава по той же формуле, что и звёзды-искры, тёмные пылевые полосы
// по внутренней кромке рукавов, розовые области звездообразования и голубые молодые скопления.
function makeGalaxyDisc(ctx, R) {
  const tex = ctx.baker.flat(NOISE + /* glsl */ `uniform float uSeed;varying vec2 vUv;
    void main(){
      vec2 q=(vUv-.5)*2.;float r=length(q);
      // плоскость повёрнута на -90° по X, поэтому угол в мире идёт в обратную сторону
      float a=-atan(q.y,q.x);
      float rr=max(r*${R.toFixed(1)},.6);
      float warp=fbm(vec3(q*2.6,uSeed))*.55;
      float phase=a-log(rr/1.2)*2.15+warp;
      float arm=pow(.5+.5*cos(2.*phase),4.);
      float clump=fbm(vec3(q*13.,uSeed*2.))*.5+.5;
      float disc=exp(-r*4.);
      float bulge=exp(-r*r*120.)*2.2+exp(-r*11.)*.55;
      float light=disc*(.05+arm*2.1*smoothstep(.03,.16,r)*(.35+clump*1.1))+bulge;
      // пыль ложится по внутреннему краю рукава
      float lane=pow(.5+.5*cos(2.*phase-.75),5.)*smoothstep(.04,.16,r)*smoothstep(.95,.35,r);
      float dn=fbm(vec3(q*24.,uSeed+5.))*.5+.5;
      light*=1.-lane*.85*(.55+.45*dn);
      vec3 col=mix(vec3(1.,.78,.52),vec3(.55,.7,1.),smoothstep(.05,.35,r)*(.4+.6*arm))*light;
      float hii=smoothstep(.74,.9,fbm(vec3(q*34.,uSeed+9.))*.5+.5)*arm*smoothstep(.1,.28,r);
      col+=vec3(1.,.32,.55)*hii*disc*2.2;
      col+=vec3(.55,.75,1.)*pow(clump,6.)*arm*disc*1.6;
      col*=smoothstep(1.,.7,r);
      gl_FragColor=vec4(sqrt(clamp(col*.5,0.,1.)),1.);
    }`, { uSeed: { value: 4.2 } }, ctx.mobile ? 1024 : 2048);
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(R * 2.3, R * 2.3), new THREE.ShaderMaterial({
    ...ADD, side: THREE.DoubleSide,
    uniforms: { uT: { value: tex }, uK: { value: 1.0 } },
    vertexShader: /* glsl */ `varying vec2 vUv;varying vec3 vN,vV;void main(){vUv=uv;vec4 w=modelMatrix*vec4(position,1.);
      vN=normalize(mat3(modelMatrix)*vec3(0.,0.,1.));vV=normalize(cameraPosition-w.xyz);gl_Position=projectionMatrix*viewMatrix*w;}`,
    // сбоку диск тоньше и плотнее, но не исчезает совсем: у настоящей галактики есть толщина
    fragmentShader: /* glsl */ `uniform sampler2D uT;uniform float uK;varying vec2 vUv;varying vec3 vN,vV;
      void main(){vec3 c=texture2D(uT,(vUv-.5)*1.15+.5).rgb;c=c*c*2.;
        float edge=abs(dot(vN,vV));float k=mix(1.6,1.,smoothstep(.0,.5,edge));
        gl_FragColor=vec4(c*uK*k,1.);}`,
  }));
  disc.rotation.x = -Math.PI / 2;
  disc.renderOrder = -1;
  return disc;
}

export function makeGalaxy(ctx) {
  // звёзды-искры поверх запечённого диска: их немного, тело галактики даёт текстура
  const N = ctx.mobile ? 14000 : 28000, R = 42;
  const pos = new Float32Array(N * 3), cl = new Float32Array(N * 3), sd = new Float32Array(N);
  const core = new THREE.Color('#fff1d6'), inner = new THREE.Color('#ffc884'), arm = new THREE.Color('#8fc6ff'),
    hii = new THREE.Color('#ff5fa8'), tmp = new THREE.Color();
  const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
  for (let i = 0; i < N; i++) {
    let x, y, z, r;
    if (i % 6 === 0) {
      r = Math.pow(Math.random(), 2.2) * R * 0.22;
      const th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
      x = r * Math.sin(ph) * Math.cos(th); y = r * Math.cos(ph) * 0.55; z = r * Math.sin(ph) * Math.sin(th);
      tmp.copy(core).lerp(inner, r / (R * 0.22));
    } else {
      r = Math.pow(Math.random(), 1.25) * R + 1.2;
      const armI = i % 2, a = armI * Math.PI + Math.log(r / 1.2) * 2.15 + gauss() * (0.22 + 6 / (r + 6));
      const spread = gauss() * (0.6 + r * 0.05);
      x = Math.cos(a) * r + spread; z = Math.sin(a) * r + gauss() * (0.6 + r * 0.05);
      y = gauss() * (0.9 - r / R * 0.6);
      tmp.copy(inner).lerp(arm, Math.min(1, r / (R * 0.55)));
      if (Math.random() < 0.05) tmp.lerp(hii, 0.85);
    }
    pos.set([x, y, z], i * 3);
    const b = 0.7 + Math.random() * 0.6;
    cl.set([tmp.r * b, tmp.g * b, tmp.b * b], i * 3);
    sd[i] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aC', new THREE.BufferAttribute(cl, 3));
  g.setAttribute('aS', new THREE.BufferAttribute(sd, 1));
  const pts = new THREE.Points(g, new THREE.ShaderMaterial({
    ...ADD, uniforms: { uTime: ctx.uTime, uSize: { value: 95 * ctx.dpr } },
    vertexShader: /* glsl */ `uniform float uTime,uSize;attribute vec3 aC;attribute float aS;varying vec3 vC;varying float vA;
    void main(){vec3 p=position;float d=length(p.xz);
      vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;
      gl_PointSize=clamp(uSize*(.3+aS*aS*1.6)/-mv.z,.6,14.);
      float core=exp(-d*.18);vC=aC*(.55+core*.8);vA=.55+.45*sin(uTime*1.5+aS*70.);}`,
    fragmentShader: POINT_FRAG,
  }));
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    const gr = x.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,245,225,1)'); gr.addColorStop(0.12, 'rgba(255,210,150,.7)');
    gr.addColorStop(0.4, 'rgba(255,140,120,.12)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const bulge = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, ...ADD, color: new THREE.Color(1.5, 1.35, 1.2) }));
  bulge.scale.set(22, 22, 1);
  const group = new THREE.Group();
  group.add(makeGalaxyDisc(ctx, R), pts, bulge);
  group.rotation.x = 0.08;
  return group;
}

export function makeStars(ctx) {
  const N = ctx.mobile ? 4000 : 8000;
  const pos = new Float32Array(N * 3), cl = new Float32Array(N * 3), sd = new Float32Array(N);
  const tmp = new THREE.Color();
  const band = new THREE.Vector3(0.3, 1, 0.15).normalize();
  for (let i = 0; i < N; i++) {
    const v = new THREE.Vector3().randomDirection();
    if (i % 2 === 0) { v.addScaledVector(band, -v.dot(band) * (0.85 + Math.random() * 0.15)); v.normalize(); }
    v.multiplyScalar(5200 + Math.random() * 600).add(new THREE.Vector3(0, 0, -1100));
    pos.set([v.x, v.y, v.z], i * 3);
    const t = Math.random();
    tmp.set(t < 0.15 ? '#ffc58a' : t < 0.3 ? '#ffe4c4' : t < 0.75 ? '#ffffff' : '#a9c8ff');
    const b = 0.4 + Math.pow(Math.random(), 6) * 6;
    cl.set([tmp.r * b, tmp.g * b, tmp.b * b], i * 3);
    sd[i] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aC', new THREE.BufferAttribute(cl, 3));
  g.setAttribute('aS', new THREE.BufferAttribute(sd, 1));
  // uBeta — скорость корабля в долях скорости света. При разгоне звёзды по-настоящему
  // смещаются вперёд (релятивистская аберрация), спереди синеют и ярчают, сзади краснеют и гаснут (Доплер).
  const pts = new THREE.Points(g, new THREE.ShaderMaterial({
    ...ADD, uniforms: { uTime: ctx.uTime, uDpr: { value: ctx.dpr }, uBeta: { value: 0 }, uHide: { value: 0 } },
    vertexShader: /* glsl */ `uniform float uTime,uDpr,uBeta,uHide;attribute vec3 aC;attribute float aS;varying vec3 vC;varying float vA;
    void main(){
      vec4 mv=modelViewMatrix*vec4(position,1.);
      float dist=length(mv.xyz);vec3 d=mv.xyz/dist;
      float c=-d.z,b=uBeta;
      float c2=(c+b)/(1.+b*c),s2=sqrt(max(0.,1.-c2*c2));
      float pl=length(d.xy);vec2 perp=pl>1e-5?d.xy/pl:vec2(0.);
      mv.xyz=vec3(perp*s2,-c2)*dist;
      gl_Position=projectionMatrix*mv;
      float D=sqrt(1.-b*b)/(1.-b*c2);
      vec3 col=aC;
      col=mix(col,col*vec3(.55,.8,1.7),clamp((D-1.)*.5,0.,1.));
      col=mix(col,col*vec3(1.7,.55,.3),clamp((1.-D)*1.6,0.,1.));
      gl_PointSize=(1.4+aS*aS*aS*3.5)*uDpr*(1.+clamp(D-1.,0.,2.)*.35);
      vC=col*clamp(D*D,.03,2.2)*(1.-uHide)*.8;vA=.6+.4*sin(uTime*(.5+aS)+aS*90.);}`,
    fragmentShader: POINT_FRAG,
  }));
  pts.frustumCulled = false;
  return pts;
}

// Туманности: настоящие снимки James Webb и Hubble (CC BY 4.0), сложением поверх неба.
// Фон снимков заранее затемнён в чёрный (scripts/prepare-assets.py), а прямоугольный край
// гасится мягкой маской, так что видна только сама туманность.
export const NEBULAE_HOME = [
  // [снимок, соотношение сторон, позиция, ширина, поворот, яркость]
  ['neb_westerlund', 1.334, [-900, 520, -3900], 3600, 0.25, 0.16],
  ['neb_carina', 1.727, [1500, -250, -4300], 4200, -0.35, 0.15],
  ['neb_tarantula', 1.73, [-300, -1000, -4700], 4300, 2.6, 0.13],
  ['neb_carina', 1.727, [-1300, -450, -2000], 2600, 2.9, 0.08],
];

export function makeNebulae(ctx, list = NEBULAE_HOME) {
  const group = new THREE.Group();
  list.forEach(([name, aspect, p, w, rot, k]) => {
    const tex = ctx.assets.get(ctx.mobile ? `${name}_m` : name, { wrap: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / aspect), new THREE.ShaderMaterial({
      ...ADD, side: THREE.DoubleSide,
      uniforms: { uT: { value: tex }, uK: { value: k }, uHide: ctx.uHide },
      vertexShader: /* glsl */ `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: /* glsl */ `uniform sampler2D uT;uniform float uK,uHide;varying vec2 vUv;
      void main(){
        vec2 q=(vUv-.5)*2.;
        float m=smoothstep(1.,.15,length(q*vec2(1.,1.08)));m*=m;
        vec3 c=pow(texture2D(uT,vUv).rgb,vec3(2.2));
        gl_FragColor=vec4(c*m*uK*(1.-uHide),1.);
      }`,
    }));
    m.position.fromArray(p); m.rotation.z = rot;
    group.add(m);
  });
  return group;
}

// Небо: настоящая панорама Млечного Пути (Solar System Scope по данным ESO, CC BY 4.0).
// Сфера всегда стоит вокруг камеры, поэтому кажется бесконечно далёкой.
export function makeSky(ctx) {
  const tex = ctx.assets.get(ctx.mobile ? 'sky_4k' : 'sky_8k');
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(8000, 64, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false,
      uniforms: { uT: { value: tex }, uK: { value: 1.6 }, uHide: ctx.uHide },
      vertexShader: /* glsl */ `varying vec3 vD;void main(){vD=(modelMatrix*vec4(position,0.)).xyz;vec4 p=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.);gl_Position=p.xyww;}`,
      fragmentShader: /* glsl */ `uniform sampler2D uT;uniform float uK,uHide;varying vec3 vD;
      void main(){
        vec3 d=normalize(vD);
        vec2 uv=vec2(atan(d.z,d.x)*.15915494+.5,asin(clamp(d.y,-1.,1.))*.31830989+.5);
        vec2 u2=vec2(fract(uv.x+.5),uv.y);
        vec2 dx=dFdx(uv),dy=dFdy(uv),dx2=dFdx(u2),dy2=dFdy(u2);
        if(abs(dx2.x)<abs(dx.x))dx.x=dx2.x;
        if(abs(dy2.x)<abs(dy.x))dy.x=dy2.x;
        vec3 c=pow(textureGrad(uT,uv,dx,dy).rgb,vec3(2.2));
        gl_FragColor=vec4(c*uK*(1.-uHide),1.);
      }`,
    }),
  );
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  // наклон, чтобы полоса Млечного Пути шла по экрану по диагонали
  mesh.rotation.set(0.35, 0.9, 0.55);
  return { mesh, update(cam) { mesh.position.copy(cam.position); } };
}

// простой детерминированный шум для формы астероидов
const h3 = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
const vn = (x, y, z) => {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const L = (a, b, t) => a + (b - a) * t;
  return L(L(L(h3(ix, iy, iz), h3(ix + 1, iy, iz), u), L(h3(ix, iy + 1, iz), h3(ix + 1, iy + 1, iz), u), v),
    L(L(h3(ix, iy, iz + 1), h3(ix + 1, iy, iz + 1), u), L(h3(ix, iy + 1, iz + 1), h3(ix + 1, iy + 1, iz + 1), u), v), w);
};

// Форма камня: пересечение случайных полупространств даёт сколы и грани, поверх — шум и кратеры.
function rockGeometry(seed, detail) {
  let st = seed * 9301 + 49297;
  const rnd = () => ((st = (st * 9301 + 49297) % 233280) / 233280);
  const unit = () => { const t = rnd() * Math.PI * 2, z = rnd() * 2 - 1, r = Math.sqrt(1 - z * z); return new THREE.Vector3(r * Math.cos(t), z, r * Math.sin(t)); };
  const planes = Array.from({ length: 9 + Math.floor(rnd() * 8) }, () => ({ n: unit(), d: 0.7 + rnd() * 0.3 }));
  const craters = Array.from({ length: 5 + Math.floor(rnd() * 7) }, () => ({ c: unit(), r: 0.18 + rnd() * 0.4, h: 0.05 + rnd() * 0.07 }));
  const stretch = new THREE.Vector3(1 + rnd() * 0.7, 0.7 + rnd() * 0.3, 0.8 + rnd() * 0.3);
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const p = geo.attributes.position, v = new THREE.Vector3(), u = new THREE.Vector3();
  const cav = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    u.fromBufferAttribute(p, i).normalize();
    let r = 1.25;
    for (const pl of planes) { const c = u.dot(pl.n); if (c > 0.05) r = Math.min(r, pl.d / c); }
    // скруглить острые рёбра, чтобы грани не выглядели как кристалл
    r = 0.8 * r + 0.2 * Math.min(r, 1);
    let dent = 0;
    for (const cr of craters) {
      const t = Math.acos(Math.min(1, u.dot(cr.c))) / cr.r;
      // чаша кратера и невысокий вал вокруг
      if (t < 1.4) dent += t < 1 ? -(1 - t * t) * cr.h : (1.4 - t) * cr.h * 0.6;
    }
    const n1 = vn(u.x * 2.2 + seed * 7, u.y * 2.2, u.z * 2.2) - 0.5, n2 = vn(u.x * 6 + seed, u.y * 6, u.z * 6) - 0.5, n3 = vn(u.x * 15, u.y * 15 + seed, u.z * 15) - 0.5;
    r *= 1 + n1 * 0.22 + n2 * 0.08 + n3 * 0.035 + dent;
    cav[i] = dent;
    v.copy(u).multiplyScalar(r).multiply(stretch);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.deleteAttribute('normal'); geo.deleteAttribute('uv');
  // затенение во впадинах: тёмные кратеры и щели
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const k = THREE.MathUtils.clamp(1 + cav[i] * 4.5, 0.55, 1.05); col.set([k, k, k], i * 3); }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const merged = mergeVertices(geo); merged.computeVertexNormals();
  return merged;
}

// Материал камня: рельеф и пятна альбедо снимаем трипланарно с настоящей карты Луны,
// у каждого камня свой участок карты. Рельеф — через производные экрана, без UV и без швов.
function rockMaterial(ctx, roughness) {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness, metalness: 0, vertexColors: true });
  const moon = ctx.assets.get('moon');
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uRock = { value: moon };
    sh.vertexShader = 'varying vec3 vRP,vRN;varying vec2 vRO;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vRP=position;vRN=normal;
      #ifdef USE_INSTANCING
        vRO=.24+.36*fract(instanceMatrix[3].xz*.0713);
      #else
        vRO=vec2(.4);
      #endif`);
    sh.fragmentShader = 'uniform sampler2D uRock;varying vec3 vRP,vRN;varying vec2 vRO;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 tw=pow(abs(normalize(vRN)),vec3(4.));tw/=tw.x+tw.y+tw.z;
        vec2 s=vec2(.07,.14);
        vec2 ua=vRP.yz*s+vRO,ub=vRP.zx*s+vRO.yx,uc=vRP.xy*s+vRO;
        // сколько текселей карты приходится на пиксель: чем дальше камень, тем больше
        float tpp=length(fwidth(vRP))*.14*2048.;
        // мелкую деталь гасим, пока она не стала мельче пикселя — иначе она мерцает при движении
        float fine=1.-smoothstep(1.5,6.,tpp);
        // рельеф берём с более грубого мипа: его производные гладкие, без «песка» по квадам 2×2
        float rh=dot(vec3(texture2D(uRock,ua,2.).r,texture2D(uRock,ub,2.).r,texture2D(uRock,uc,2.).r),tw);
        float ra=dot(vec3(texture2D(uRock,ua,.75).r,texture2D(uRock,ub,.75).r,texture2D(uRock,uc,.75).r),tw);
        float avg=.42;
        ra=mix(avg,ra,.35+.65*fine);
        diffuseColor.rgb*=.66+ra*ra*.7;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {vec2 dH=vec2(dFdx(rh),dFdy(rh));vec3 sx=dFdx(-vViewPosition),sy=dFdy(-vViewPosition);
         vec3 r1=cross(sy,normal),r2=cross(normal,sx);float det=dot(sx,r1);
         vec3 gr=sign(det)*(dH.x*r1+dH.y*r2);normal=normalize(abs(det)*normal-gr*(.55*fine));}`);
  };
  return mat;
}

export function makeAsteroids(ctx, box) {
  const group = new THREE.Group();
  const total = ctx.mobile ? 420 : 1100;
  const VARIANTS = 6;
  const mat = rockMaterial(ctx, 0.95);
  const meshes = Array.from({ length: VARIANTS }, (_, k) => {
    const im = new THREE.InstancedMesh(rockGeometry(k + 1, ctx.mobile ? 3 : 4), mat, Math.ceil(total / VARIANTS));
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(im);
    return im;
  });
  // мелкий гравий: простая геометрия, много экземпляров, не вращается
  const gravelN = ctx.mobile ? 900 : 2600;
  const gravel = new THREE.InstancedMesh(rockGeometry(11, 1), rockMaterial(ctx, 1), gravelN);
  group.add(gravel);

  // палитра реальных астероидов: серые каменные (S), тёмные углистые (C), ржавые металлические (M)
  const pick = (c) => {
    const t = Math.random();
    if (t < 0.45) c.setHSL(0.07 + Math.random() * 0.04, 0.12 + Math.random() * 0.12, 0.42 + Math.random() * 0.18);
    else if (t < 0.85) c.setHSL(0.08, 0.05 + Math.random() * 0.06, 0.22 + Math.random() * 0.12);
    else c.setHSL(0.04 + Math.random() * 0.03, 0.28 + Math.random() * 0.15, 0.36 + Math.random() * 0.14);
    return c;
  };
  const place = (s) => {
    let x, y, z;
    do {
      x = box.x[0] + Math.random() * (box.x[1] - box.x[0]);
      y = (Math.random() + Math.random() + Math.random() - 1.5) * box.h;
      z = box.z[0] + Math.random() * (box.z[1] - box.z[0]);
    } while (box.clear(x, y, z, s));
    return new THREE.Vector3(x, y, z);
  };
  const items = [], tint = new THREE.Color();
  meshes.forEach((im) => {
    for (let i = 0; i < im.count; i++) {
      const s = Math.random() < 0.03 ? 3.5 + Math.random() * 3 : 0.25 + Math.pow(Math.random(), 3) * 2.6;
      // крупные вращаются медленнее
      items.push({ im, i, p: place(s), s, r: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6), w: (Math.random() - 0.5) * 0.6 / (0.6 + s * 0.4) });
      im.setColorAt(i, pick(tint));
    }
  });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  for (let i = 0; i < gravelN; i++) {
    const s = 0.04 + Math.pow(Math.random(), 2) * 0.22;
    q.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
    gravel.setMatrixAt(i, m4.compose(place(s), q, sc.setScalar(s)));
    gravel.setColorAt(i, pick(tint));
  }

  // пыль пояса: мягкие тусклые пылинки, подсвеченные солнцем, дают глубину
  const dustN = ctx.mobile ? 2500 : 7000;
  const dp = new Float32Array(dustN * 3), ds = new Float32Array(dustN);
  for (let i = 0; i < dustN; i++) { dp.set(place(0).toArray(), i * 3); ds[i] = Math.random(); }
  const dg = new THREE.BufferGeometry();
  dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
  dg.setAttribute('aS', new THREE.BufferAttribute(ds, 1));
  const dust = new THREE.Points(dg, new THREE.ShaderMaterial({
    ...ADD, uniforms: { uSize: { value: 22 * ctx.dpr } },
    vertexShader: /* glsl */ `uniform float uSize;attribute float aS;varying float vA;
      void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;
        gl_PointSize=clamp(uSize*(.4+aS)/-mv.z,1.,6.);vA=(.25+aS*.35)*smoothstep(260.,30.,-mv.z);}`,
    fragmentShader: /* glsl */ `varying float vA;void main(){float d=length(gl_PointCoord-.5);if(d>.5)discard;
      gl_FragColor=vec4(vec3(1.,.86,.7)*vA*smoothstep(.5,.0,d)*.35,1.);}`,
  }));
  group.add(dust);

  const write = () => {
    items.forEach((it) => { q.setFromEuler(it.r); sc.setScalar(it.s); m4.compose(it.p, q, sc); it.im.setMatrixAt(it.i, m4); });
    meshes.forEach((im) => { im.instanceMatrix.needsUpdate = true; });
  };
  write();
  meshes.forEach((im) => { im.instanceColor.needsUpdate = true; });
  gravel.instanceMatrix.needsUpdate = true; gravel.instanceColor.needsUpdate = true;
  return {
    group,
    update(dt, active) {
      if (!active) return;
      items.forEach((it) => { it.r.x += it.w * dt; it.r.y += it.w * 0.7 * dt; });
      write();
    },
  };
}

export function makeWarp(ctx) {
  const N = ctx.mobile ? 800 : 2000, pos = new Float32Array(N * 6), data = [];
  for (let i = 0; i < N; i++) { const a = Math.random() * Math.PI * 2, r = 2 + Math.random() * 22; data.push([Math.cos(a) * r, Math.sin(a) * r, -Math.random() * 300]); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  // голова полосы яркая, хвост гаснет; у центра свет синее (доплер), к краям теплее
  const cols = new Float32Array(N * 6), cc = new THREE.Color();
  data.forEach(([x, y], i) => {
    const t = Math.min(1, Math.hypot(x, y) / 24);
    cc.setRGB(0.7 + t * 0.7, 0.85 + t * 0.1, 1.5 - t * 0.7);
    cols.set([cc.r, cc.g, cc.b, 0, 0, 0], i * 6);
  });
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const mat = new THREE.LineBasicMaterial({ vertexColors: true, opacity: 0, ...ADD });
  const lines = new THREE.LineSegments(g, mat);
  lines.frustumCulled = false;
  return {
    lines,
    update(dt, w) {
      mat.opacity = w * 0.75 * (1 - Math.max(0, w - 0.85) * 2);
      lines.visible = w > 0.01;
      if (!lines.visible) return;
      const speed = 30 + w * w * 900, len = 0.3 + w * w * 70;
      for (let i = 0; i < N; i++) {
        const d = data[i]; d[2] += speed * dt; if (d[2] > 0) d[2] -= 300;
        pos[i * 6] = pos[i * 6 + 3] = d[0]; pos[i * 6 + 1] = pos[i * 6 + 4] = d[1];
        pos[i * 6 + 2] = d[2]; pos[i * 6 + 5] = d[2] - len;
      }
      g.attributes.position.needsUpdate = true;
    },
  };
}

// Тоннель гиперпространства: цилиндр вокруг камеры с бегущими световыми струями
export function makeTunnel(ctx) {
  const geo = new THREE.CylinderGeometry(10, 10, 700, 64, 1, true);
  geo.rotateX(Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    ...ADD, side: THREE.BackSide,
    uniforms: { uTime: ctx.uTime, uO: { value: 0 } },
    vertexShader: /* glsl */ `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: /* glsl */ `uniform float uTime,uO;varying vec2 vUv;
    float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
      return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
    void main(){
      float a=vUv.x+vUv.y*.6+uTime*.05;
      float z=vUv.y*24.+uTime*9.;
      float s1=n(vec2(a*48.,z*.35)),s2=n(vec2(a*120.+3.,z*.8)),s3=n(vec2(a*9.,z*.12-uTime*.4));
      float streak=pow(s1,5.)*1.6+pow(s2,8.)*1.2;
      vec3 col=mix(vec3(.12,.3,1.),vec3(.6,.2,1.),s3)*(.55+streak*1.6);
      col+=vec3(.6,.9,1.)*pow(s2,14.)*3.;
      float core=smoothstep(.15,1.,vUv.y);col*=1.-core*.35;
      float fade=smoothstep(0.,.25,vUv.y)*smoothstep(1.,.6,vUv.y);
      gl_FragColor=vec4(col*fade*uO,1.);
    }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.z = -330;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, set(o) { mat.uniforms.uO.value = o; mesh.visible = o > 0.01; } };
}

// Пара звёзд в системе выхода: светящиеся диски с ореолом, которые подхватит bloom
export function makeBinarySuns(center, dir) {
  const group = new THREE.Group();
  const tex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    const gr = x.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.06, 'rgba(255,255,255,1)');
    gr.addColorStop(0.1, 'rgba(255,255,255,.5)'); gr.addColorStop(0.35, 'rgba(255,255,255,.08)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const sun = (color, size, offset) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, ...ADD, color }));
    s.scale.set(size, size, 1);
    s.position.copy(center).addScaledVector(dir, 3200).add(offset);
    group.add(s);
  };
  sun(new THREE.Color(2.6, 2.9, 3.4), 900, new THREE.Vector3(0, 0, 0));
  sun(new THREE.Color(3.2, 1.6, 0.6), 520, new THREE.Vector3(-260, -140, 120));
  return group;
}
