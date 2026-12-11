// Сборка сцены, путь камеры по остановкам и рендер с bloom.
import * as THREE from 'three';
import { createPost } from './post.js';
import { createAssets } from './assets.js';
import { makeCockpit } from './cockpit.js';
import { makePlanet, makeStar } from './bodies.js';
import { createBaker } from './bake.js';
import { makeGalaxy, makeStars, makeNebulae, makeAsteroids, makeWarp, makeTunnel, makeBinarySuns, makeSky } from './space.js';
import { STAR, PLANETS, JUMP, ARRIVAL } from '../content.js';

const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);

export function createWorld(canvas, { mobile, reduce }) {
  // качество: максимум для экрана, дальше его подстраивает счётчик FPS
  const maxDpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.25 : 1.5);
  let dpr = maxDpr;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(dpr);
  renderer.setSize(innerWidth, innerHeight);
  renderer.setClearColor(0x010208, 1);
  // тонмаппинг делает постобработка (ACES), рендерер отдаёт линейный HDR
  renderer.toneMapping = THREE.NoToneMapping;

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 9000);
  scene.add(cam);

  const uTime = { value: 0 };
  const light = new THREE.Vector3(-0.8, 0.25, 0.55).normalize();
  const baker = createBaker(renderer, { mobile });
  const assets = createAssets(renderer);
  const uHide = { value: 0 };
  const ctx = { mobile, dpr, uTime, uHide, light, baker, assets, texPlanet: mobile ? 1024 : 2048, texMoon: mobile ? 256 : 512 };
  const sky = makeSky(ctx);
  scene.add(sky.mesh);

  scene.add(new THREE.AmbientLight(0x223344, 0.15));
  const sunLight = new THREE.DirectionalLight(0xfff1dd, 3.2);
  sunLight.position.copy(light).multiplyScalar(100);
  scene.add(sunLight);

  const galaxy = makeGalaxy(ctx);
  const stars = makeStars(ctx);
  scene.add(galaxy, stars, makeNebulae(ctx));

  const star = makeStar(STAR, ctx);
  scene.add(star.group);

  const bodies = PLANETS.filter((p) => p.type !== 'belt').map((p) => makePlanet(p, ctx));
  bodies.forEach((b) => scene.add(b.group));

  const beltPath = (z) => { const t = (z + 892) / -312; return [33 - 61 * t, 19 * t]; };
  const belt = makeAsteroids(ctx, {
    x: [-130, 130], z: [-1150, -1010], h: 22,
    clear: (x, y, z, s) => { const [px, py] = beltPath(z); return Math.hypot(x - px, y - py) < 7 + s * 1.6; },
  });
  scene.add(belt.group);

  const warp = makeWarp(ctx);
  cam.add(warp.lines);
  const tunnel = makeTunnel(ctx);
  cam.add(tunnel.mesh);
  const cockpit = makeCockpit();
  cam.add(cockpit.group, cockpit.lights);

  // --- система выхода после прыжка: свой свет от двойной звезды, своя туманность
  const light2 = new THREE.Vector3(0.45, 0.18, -0.87).normalize();
  const arrival = new THREE.Group();
  const aPlanet = makePlanet(ARRIVAL, { ...ctx, light: light2 });
  arrival.add(aPlanet.group, makeBinarySuns(aPlanet.group.position, light2),
    makeNebulae(ctx, [['neb_tarantula', 1.73, [700, 500, -9200], 7800, 0.4, 0.22], ['neb_westerlund', 1.334, [-2600, -900, -8600], 4600, -0.6, 0.12]]));
  const sun2 = aPlanet.group.position.clone().addScaledVector(light2, 3200);
  arrival.visible = false;
  scene.add(arrival);

  // --- остановки камеры
  let curve, looks;
  const V = (a) => new THREE.Vector3(...a);
  const keyFor = (p, portrait) => {
    const r = p.r, ex = p.ring ? 1.5 : 1, D = r * 3.3 * ex, P = V(p.pos);
    if (portrait) return [P.clone().add(V([0, r * (p.ring ? 0.75 : 0.2), D * 1.45])), P.clone().add(V([0, -r * 1.05, 0]))];
    const s = p.side === 'L' ? 1 : -1;
    return [P.clone().add(V([s * r * 1.3 * ex, r * 0.35 * ex, D])), P.clone().add(V([s * r * 1.6 * ex, 0, 0]))];
  };
  const buildPath = () => {
    const portrait = innerWidth < innerHeight * 0.9;
    const keys = [
      [V([0, 58, 112]), V([0, 0, 0])],
      portrait ? [V([0, 24, 70]), V([0, -14, -4])] : [V([34, 16, 46]), V([16, -2, -6])],
      keyFor({ ...STAR, side: 'L' }, portrait),
      ...PLANETS.map((p) => (p.type === 'belt' ? [V([6, 4, -1000]), V([-10, 0, -1100])] : keyFor(p, portrait))),
      [V([0, 2, -1990]), V([0, 0, -3000])],
      [V([0, 0, -2150]), V([0, 0, -3500])],
    ];
    curve = new THREE.CatmullRomCurve3(keys.map((k) => k[0]), false, 'centripetal');
    looks = keys.map((k) => k[1]);
    cam.fov = portrait ? 62 : 50;
  };
  let arriveKey;
  const buildArrive = () => { arriveKey = keyFor(ARRIVAL, innerWidth < innerHeight * 0.9); };
  buildPath(); buildArrive();
  cockpit.layout(cam.fov, cam.aspect);
  const KEYS = looks.length;

  // --- пост-обработка
  const post = createPost(renderer, scene, cam, { mobile });
  post.setSize(innerWidth, innerHeight);
  const { composer, bloom } = post;

  // блик объектива: звезда на экране и не закрыта планетой
  const ndc = new THREE.Vector3(), ray = new THREE.Ray(), sph = new THREE.Sphere(), toSun = new THREE.Vector3();
  const tintHome = new THREE.Color(1, 0.8, 0.55), tintAway = new THREE.Color(0.8, 0.9, 1);
  let flareVis = 0;
  const updateFlare = (dt, arrivedNow) => {
    const src = arrivedNow ? sun2 : star.group.position;
    const occluders = arrivedNow ? [aPlanet] : bodies.filter((b) => b.group.visible);
    let vis = 0;
    ndc.copy(src).project(cam);
    toSun.subVectors(src, cam.position);
    const ahead = toSun.dot(cam.getWorldDirection(tmpV)) > 0;
    if (ahead && Math.abs(ndc.x) < 1.3 && Math.abs(ndc.y) < 1.3) {
      vis = sm(1.3, 0.85, Math.max(Math.abs(ndc.x), Math.abs(ndc.y)));
      ray.set(cam.position, toSun.clone().normalize());
      const dist = toSun.length();
      for (const b of occluders) {
        sph.set(b.group.getWorldPosition(tmpV), b.cfg.r * 1.02);
        const hit = ray.intersectSphere(sph, ndc2);
        if (hit && hit.distanceTo(cam.position) < dist) { vis = 0; break; }
      }
      // вблизи огромного диска звезды блик не нужен: она и так заливает кадр
      if (!arrivedNow) vis *= sm(160, 420, dist);
    }
    flareVis += (vis - flareVis) * Math.min(1, dt * 8);
    post.setFlare(ndc.x * 0.5 + 0.5, ndc.y * 0.5 + 0.5, flareVis * (1 - J.tunnel) * (arrivedNow ? 1.1 : 0.8), arrivedNow ? tintAway : tintHome);
  };
  const ndc2 = new THREE.Vector3();

  const look = new THREE.Vector3(), tmpV = new THREE.Vector3();
  let k = 0, mx = 0, my = 0, baseFov = cam.fov;

  // --- гиперпрыжок: зарядка → разгон → тоннель → выход (тайминги в content.js)
  let seq = null, arrived = false, exitFired = false;
  const J = { beta: 0, w: 0, tunnel: 0, fov: 0, shake: 0, roll: 0, phase: '' };
  const jumpParams = (t) => {
    const charge = sm(0, JUMP.charge, t), accel = sm(JUMP.charge, JUMP.accel, t);
    if (t < JUMP.exit) {
      const tn = sm(JUMP.accel - 0.6, JUMP.accel + 0.4, t);
      J.beta = 0.12 * charge + 0.86 * accel;
      J.w = 0.18 * charge + 0.82 * accel;
      J.tunnel = tn;
      J.fov = -8 * charge * (1 - accel) + 58 * accel;
      J.shake = 0.05 * charge + 0.22 * accel * (1 - tn * 0.5);
      J.roll = tn * Math.sin(t * 0.9) * 0.12;
      J.phase = t < JUMP.charge ? 'charge' : t < JUMP.accel ? 'accel' : 'tunnel';
    } else {
      const e = t - JUMP.exit, relax = Math.max(0, 1 - e / JUMP.settle);
      J.beta = 0.35 * relax * relax; J.w = 0; J.tunnel = 0;
      J.fov = 58 * relax * relax * relax;
      J.shake = 0.5 * Math.max(0, 1 - e * 2.5);
      J.roll = 0; J.phase = 'exit';
    }
  };
  const shakeAt = (t, a) => [Math.sin(t * 37.1) * Math.sin(t * 13.3) * a, Math.sin(t * 29.7 + 1) * Math.sin(t * 17.9) * a];

  // адаптивное разрешение: держим около 60 кадров в секунду
  // Смена разрешения пересоздаёт буферы постобработки и даёт заметный рывок, поэтому:
  // понижаем только при устойчиво низком FPS, повышаем редко и никогда не выше уровня,
  // на котором уже не справлялись (иначе качество качалось бы туда-обратно).
  let fpsT = 0, fpsN = 0, good = 0, bad = 0, ceiling = maxDpr;
  const applyDpr = (v) => {
    dpr = v;
    renderer.setPixelRatio(dpr);
    post.setSize(innerWidth, innerHeight);
  };
  const tuneQuality = (dt) => {
    if (api.debug.noTune) return;
    fpsT += dt; fpsN++;
    if (fpsT < 1.5) return;
    const fps = fpsN / fpsT; fpsT = 0; fpsN = 0;
    if (fps < 40 || (fps < 52 && ++bad >= 2)) {
      bad = 0; good = 0;
      if (dpr > 0.6) { ceiling = Math.max(0.6, +(dpr - 0.05).toFixed(2)); applyDpr(Math.max(0.6, +(dpr - 0.25).toFixed(2))); }
    } else if (fps >= 52) {
      bad = 0;
      if (fps > 58 && dpr < ceiling && ++good >= 5) { good = 0; applyDpr(Math.min(ceiling, +(dpr + 0.1).toFixed(2))); }
    }
  };

  // далёкие объекты не рисуем вовсе
  const far = [star, ...bodies].map((b) => ({ g: b.group, d: 650 + b.cfg.r * 25 }));
  const beltK = PLANETS.findIndex((p) => p.type === 'belt') + 3;

  const api = {
    keys: KEYS,
    get quality() { return dpr; },
    debug: { renderer, scene, composer, bloom, post, applyDpr, galaxy, belt, bodies, star, sky },
    async warmup(onProgress) {
      await assets.wait((i, n) => onProgress?.(i, n, 'load'));
      await baker.run((i, n) => onProgress?.(i, n, 'bake'));
      // скрытые до прыжка объекты тоже компилируем заранее, чтобы на выходе не было рывка
      arrival.visible = true; tunnel.mesh.visible = true; cockpit.group.visible = true;
      await renderer.compileAsync(scene, cam);
      arrival.visible = false; tunnel.mesh.visible = false; cockpit.group.visible = false;
      fpsT = 0; fpsN = 0;
    },
    setPointer(x, y) { mx = x; my = y; },
    onEvent: null,
    get arrived() { return arrived; },
    get jumping() { return !!seq; },
    jump() { if (seq) return false; seq = { t: 0 }; exitFired = false; return true; },
    resize() {
      renderer.setSize(innerWidth, innerHeight);
      post.setSize(innerWidth, innerHeight);
      cam.aspect = innerWidth / innerHeight;
      buildPath(); buildArrive(); baseFov = cam.fov;
      cockpit.layout(cam.fov, cam.aspect);
      cam.updateProjectionMatrix();
    },
    // kTarget — дробный номер остановки (0..KEYS-1)
    frame(dt, kTarget) {
      uTime.value += dt * (reduce ? 0.25 : 1);
      if (!arrived && !seq) k += (kTarget - k) * Math.min(1, dt * 3);
      const i = Math.min(KEYS - 2, Math.floor(k)), f = ease(Math.min(1, k - i));
      const kk = i + f;

      // ход прыжка
      if (seq) {
        seq.t += dt * (reduce ? 1.6 : 1);
        jumpParams(seq.t);
        if (!exitFired && seq.t >= JUMP.exit) {
          exitFired = true; arrived = !arrived;
          api.onEvent?.('exit', arrived);
        }
        if (seq.t >= JUMP.exit + JUMP.settle) { seq = null; Object.assign(J, { beta: 0, w: 0, tunnel: 0, fov: 0, shake: 0, roll: 0, phase: '' }); api.onEvent?.('done', arrived); }
      }

      // камера: маршрут или система выхода
      if (arrived) {
        const t = uTime.value;
        cam.position.copy(arriveKey[0]).add(tmpV.set(Math.sin(t * 0.06) * 4, Math.sin(t * 0.045) * 2, Math.cos(t * 0.05) * 3));
        look.copy(arriveKey[1]);
      } else {
        curve.getPoint(kk / (KEYS - 1), cam.position);
        look.copy(looks[i]).lerp(looks[i + 1], f);
      }
      cam.position.x += mx * 1.6; cam.position.y -= my * 1.1;
      cam.lookAt(look);
      if (J.shake > 0 && !reduce) {
        const [sx, sy] = shakeAt(uTime.value, J.shake);
        cam.rotateX(sy * 0.02); cam.rotateY(sx * 0.02);
      }
      if (J.roll) cam.rotateZ(J.roll);

      // фон перед прыжком чуть тянется, а сам прыжок даёт полную скорость
      const ambient = arrived ? 0 : 0.22 * sm(KEYS - 1.8, KEYS - 1.05, kk);
      const w = Math.min(1, Math.max(ambient, J.w));
      cam.fov = baseFov + ambient * 10 + J.fov; cam.updateProjectionMatrix();
      warp.update(dt * (reduce ? 0.3 : 1), w);
      tunnel.set(J.tunnel * (reduce ? 0.5 : 1));
      stars.material.uniforms.uBeta.value = J.beta;
      stars.material.uniforms.uHide.value = J.tunnel * 0.85;
      uHide.value = Math.max(J.tunnel * 0.9, sm(0.5, 0.95, w) * 0.6);
      sky.update(cam);
      updateFlare(dt, arrived);
      post.setAberration(1 + w * 6 + J.shake * 10);
      // кабина: на маршруте спрятана, на секции прыжка и в прыжке видна целиком
      const cockpitTarget = seq ? 1 : arrived ? 0.35 : sm(KEYS - 1.7, KEYS - 1.05, kk);
      const zoom = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(baseFov / 2));
      cockpit.update(dt, { target: reduce ? Math.min(cockpitTarget, 0.6) : cockpitTarget, shake: reduce ? 0 : J.shake, beta: J.beta, phase: J.phase, arrived, zoom });
      post.setGlass(0.35 + cockpit.reveal * 0.65);
      bloom.intensity = 0.9 + w * 0.35;

      arrival.visible = arrived;
      if (arrived) aPlanet.update(dt);
      galaxy.rotation.y += dt * 0.004;
      galaxy.visible = !arrived && kk < 3.2;
      far.forEach((o) => { o.g.visible = !arrived && o.g.position.distanceTo(cam.position) < o.d; });
      star.update(dt, cam);
      bodies.forEach((b) => { if (b.group.visible) b.update(dt); });
      belt.group.visible = !arrived && Math.abs(kk - beltK) < 2.2;
      belt.update(dt, belt.group.visible && Math.abs(kk - beltK) < 1.4);
      composer.render(dt);
      tuneQuality(dt);
      return { kk, w, beta: J.beta, phase: J.phase, seqT: seq ? seq.t : -1, arrived };
    },
  };
  return api;
}
