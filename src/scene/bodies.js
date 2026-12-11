// Планеты, луны, кольца, атмосферы и звезда.
// Поверхности запекаются в текстуры при загрузке (см. bake.js), а каждый кадр
// шейдер только читает их и считает освещение.
import * as THREE from 'three';
import { RING, SPHERE_VERT } from '../shaders/noise.js';
import { RUNTIME_FRAG, CLOUDS_FRAG } from '../shaders/planets.js';

const col = (c) => new THREE.Color(c ?? '#000000');
const NEEDS_B = { terra: true, lava: true, desert: true, gas: false, frozen: false, sun: false };

// атмосфера: аналитическая оптическая толщина по лучу от камеры
const ATMO_VERT = /* glsl */ `varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;
const ATMO_FRAG = /* glsl */ `
uniform vec3 uCenter,uLight,uAtm;uniform float uR,uH,uK;varying vec3 vW;
void main(){
  vec3 dir=normalize(vW-cameraPosition);
  vec3 pc=cameraPosition+dir*dot(uCenter-cameraPosition,dir);
  float b=length(pc-uCenter)/uR;
  vec3 n=normalize(pc-uCenter);
  float sun=smoothstep(-.35,.5,dot(n,uLight));
  float a=b>1.?exp(-(b-1.)/uH):exp(-(1.-b)/(uH*5.))*.55;
  vec3 c=mix(vec3(1.,.45,.2)*.8,uAtm,smoothstep(-.1,.4,dot(n,uLight)));
  gl_FragColor=vec4(c*a*sun*uK,1.);
}`;

const RING_VERT = /* glsl */ `varying vec3 vW;varying float vD;uniform float uR;
void main(){vD=length(position.xy)/uR;vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;
const RING_FRAG = RING + /* glsl */ `
uniform vec3 uCenter,uLight,uA,uB;uniform float uR;uniform sampler2D uRT;varying vec3 vW;varying float vD;
void main(){
#ifdef RING_TEX
  // настоящий радиальный профиль колец Сатурна: цвет и плотность
  vec4 rt=textureLod(uRT,vec2((vD-1.24)/1.09,.5),0.);
  float dens=rt.a;
#else
  float dens=ringDensity(vD);
#endif
  if(dens<.01)discard;
  vec3 oc=vW-uCenter;float bb=dot(oc,uLight);float cc=dot(oc,oc)-uR*uR;
  float sh=(bb*bb-cc>0.&&bb<0.)?.06:1.;
  float x=(vD-1.24)/1.18;
#ifdef RING_TEX
  vec3 c=pow(rt.rgb,vec3(2.2))*1.25;
#else
  vec3 c=mix(uA,uB,vnoise1(x*40.)*.6+x*.4);
#endif
  vec3 V=normalize(cameraPosition-vW);
  float fwd=pow(max(dot(-V,uLight),0.),6.)*.8;
  gl_FragColor=vec4(c*(1.3+fwd)*sh,dens*.92);
}`;

const surfaceMaterial = (type, tex, extra, ctx, needsB = NEEDS_B[type]) => new THREE.ShaderMaterial({
  uniforms: {
    uTime: ctx.uTime, uLight: { value: ctx.light },
    uA: { value: tex.A.texture }, uB: { value: tex.B?.texture ?? null }, uCl: { value: null }, uRT: { value: null },
    uRing: { value: 0 }, uCloudOff: { value: 0 },
    uAtm: { value: col(extra.atm) }, uC3: { value: col(extra.c?.[2]) }, uC4: { value: col(extra.c?.[3]) },
  },
  defines: { [`T_${type.toUpperCase()}`]: 1, ...(needsB ? { NEEDS_B: 1 } : {}) },
  vertexShader: SPHERE_VERT, fragmentShader: RUNTIME_FRAG,
});

// униформы запекания по реальной карте: какая текстура, отражение, сдвиг по долготе, доля перекраски
function mapUniforms(m, ctx) {
  return {
    uMap: { value: ctx.assets.get(m.tex) },
    uMap2: { value: m.night ? ctx.assets.get(m.night) : ctx.assets.blank },
    uXf: { value: new THREE.Vector4(m.flip?.[0] ?? 0, m.flip?.[1] ?? 0, m.off ?? 0, 0) },
    uMix: { value: m.mix ?? 1 },
    uLandM: { value: m.land ? new THREE.Matrix3().set(...m.land) : new THREE.Matrix3() },
  };
}

export function makePlanet(cfg, ctx, small = false) {
  const { light, baker } = ctx;
  const group = new THREE.Group();
  group.position.fromArray(cfg.pos);
  group.rotation.z = cfg.tilt ?? 0.3;
  const seg = small ? 48 : ctx.mobile ? 72 : 112;
  const size = small ? ctx.texMoon : ctx.texPlanet;

  const bakeUni = {
    uSeed: { value: cfg.seed ?? 1 },
    uC1: { value: col(cfg.c[0]) }, uC2: { value: col(cfg.c[1]) }, uC3: { value: col(cfg.c[2]) },
    uC4: { value: col(cfg.c[3]) }, uC5: { value: col(cfg.c[4]) },
    uStorm: { value: new THREE.Vector3(...(cfg.storm ?? [1, -0.35, 0.6])) },
    uStormSize: { value: cfg.stormSize ?? 0.12 }, uBands: { value: cfg.bands ?? 4 }, uContrast: { value: cfg.contrast ?? 1 },
  };
  // реальная карта поверхности: форма материков, кратеры, полосы
  const map = cfg.map;
  if (map) Object.assign(bakeUni, mapUniforms(map, ctx));
  const needsB = NEEDS_B[cfg.type] || (!!map && cfg.type === 'frozen');
  const tex = baker.surface(cfg.type, bakeUni, size, needsB, !!map);
  const mat = surfaceMaterial(cfg.type, tex, cfg, ctx, needsB);
  mat.uniforms.uRing.value = cfg.ring ? 1 : 0;
  const ringTex = cfg.ring && map?.ring ? ctx.assets.get(map.ring, { wrap: false, mips: false }) : null;
  if (ringTex) { mat.uniforms.uRT.value = ringTex; mat.defines.RING_TEX = 1; }
  const body = new THREE.Mesh(new THREE.SphereGeometry(cfg.r, seg, seg / 2), mat);
  group.add(body);

  let clouds = null;
  if (cfg.clouds) {
    const ct = map?.clouds
      ? baker.surface('clouds', { ...bakeUni, ...mapUniforms({ tex: map.clouds, flip: map.cloudFlip, off: map.cloudOff }, ctx) }, size, false, true)
      : baker.surface('clouds', { ...bakeUni }, size, false);
    mat.uniforms.uCl.value = ct.A.texture;
    clouds = new THREE.Mesh(
      new THREE.SphereGeometry(cfg.r * 1.012, seg, seg / 2),
      new THREE.ShaderMaterial({
        uniforms: { uA: { value: ct.A.texture }, uLight: { value: light }, uTime: ctx.uTime, uAtm: { value: col(cfg.atm) } },
        vertexShader: SPHERE_VERT, fragmentShader: CLOUDS_FRAG, transparent: true, depthWrite: false,
      }),
    );
    group.add(clouds);
  }

  if (cfg.atm) {
    group.add(new THREE.Mesh(
      new THREE.SphereGeometry(cfg.r * (1 + (cfg.atmH ?? 0.03) * 4), 64, 32),
      new THREE.ShaderMaterial({
        uniforms: { uCenter: { value: group.position }, uLight: { value: light }, uAtm: { value: col(cfg.atm) },
          uR: { value: cfg.r }, uH: { value: cfg.atmH ?? 0.03 }, uK: { value: cfg.atmK ?? 1.6 } },
        vertexShader: ATMO_VERT, fragmentShader: ATMO_FRAG,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      }),
    ));
  }

  if (cfg.ring) {
    const ring = new THREE.Mesh(
      ringTex ? new THREE.RingGeometry(cfg.r * 1.24, cfg.r * 2.33, 256, 1) : new THREE.RingGeometry(cfg.r * 1.22, cfg.r * 2.45, 192, 1),
      new THREE.ShaderMaterial({
        uniforms: { uCenter: { value: group.position }, uLight: { value: light }, uR: { value: cfg.r },
          uA: { value: col(cfg.ring[0]) }, uB: { value: col(cfg.ring[1]) }, uRT: { value: ringTex } },
        defines: ringTex ? { RING_TEX: 1 } : {},
        vertexShader: RING_VERT, fragmentShader: RING_FRAG,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    group.add(ring);
  }

  const moons = (cfg.moons ?? []).map((m, i) => {
    const pivot = new THREE.Group();
    pivot.rotation.x = m.incl ?? 0.1;
    const moon = makePlanet({ ...m, pos: [m.orbit, 0, 0], tilt: 0 }, ctx, true);
    pivot.add(moon.group);
    pivot.userData = { speed: m.speed ?? 0.05 };
    pivot.rotation.y = m.phase ?? i * 2.1;
    group.add(pivot);
    return { pivot, moon };
  });

  const spin = cfg.spin ?? 0.03;
  return {
    group, body, cfg,
    update(dt) {
      body.rotation.y += dt * spin;
      if (clouds) {
        clouds.rotation.y += dt * spin * 1.25;
        mat.uniforms.uCloudOff.value = body.rotation.y - clouds.rotation.y;
      }
      moons.forEach(({ pivot, moon }) => { pivot.rotation.y += dt * pivot.userData.speed; moon.update(dt); });
    },
  };
}

// звезда: запечённая грануляция + дешёвая корона-билборд
export function makeStar(cfg, ctx) {
  const group = new THREE.Group();
  group.position.fromArray(cfg.pos);
  const tex = ctx.baker.surface('sun', { uSeed: { value: 3 } }, ctx.texMoon * 2, false);
  const body = new THREE.Mesh(new THREE.SphereGeometry(cfg.r, 96, 48), surfaceMaterial('sun', tex, {}, ctx));
  // корона: большая плоскость, свет спадает как 1/r² и плавно уходит в ноль задолго до края,
  // поэтому граница плоскости нигде не видна
  const CR = 16;
  const corona = new THREE.Mesh(
    new THREE.PlaneGeometry(cfg.r * CR * 2, cfg.r * CR * 2),
    new THREE.ShaderMaterial({
      uniforms: { uTime: ctx.uTime, uR: { value: CR } },
      vertexShader: /* glsl */ `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: /* glsl */ `uniform float uTime,uR;varying vec2 vUv;
      void main(){
        vec2 q=(vUv-.5)*2.;float d=length(q)*uR;
        // окно: (1-x²)³ гладко доходит до нуля вместе с производными
        float wnd=pow(clamp(1.-d*d/(uR*uR),0.,1.),3.);
        if(wnd<=0.)discard;
        float a=atan(q.y,q.x);float t=uTime*.05;
        float n=.5+.5*sin(a*5.+t)*sin(a*9.-t*1.3+1.)*sin(a*3.+t*.7+2.);
        float n2=.5+.5*sin(a*23.+t*2.)*sin(a*31.-t*1.7);
        float x=max(d-1.,0.);
        // ядро у края диска, затем широкий ореол по закону 1/(1+x²)
        float glow=exp(-x*2.4)*.85+.22/(1.+x*x*1.6)+.03/(1.+x*.35);
        // лучи вытягиваются далеко, но тоже гаснут по степенному закону
        float rays=(pow(n,3.)*1.1+pow(n2,4.)*.5)/(1.+x*x*1.4);
        float v=(glow+rays*.7)*smoothstep(.98,1.06,d)*wnd;
        // мягкий ореол не ложится поверх самого диска, иначе он его засвечивает
        gl_FragColor=vec4(vec3(1.,.55,.2)*v*1.35+vec3(1.,.82,.6)*glow*wnd*.35*smoothstep(.97,1.03,d),1.);
      }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }),
  );
  group.add(body, corona);
  return {
    group, body, cfg,
    update(dt, cam) { body.rotation.y += dt * 0.01; corona.quaternion.copy(cam.quaternion); },
  };
}
