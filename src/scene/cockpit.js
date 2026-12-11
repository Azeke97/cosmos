// Кабина корабля на переднем плане: стойки фонаря, приборная панель с живыми экранами
// и подсветка от экранов. Всё прикреплено к камере. Во время прокрутки кабина спрятана
// за краями кадра, на секции прыжка выезжает целиком.
import * as THREE from 'three';

const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// экран приборной панели: рисуем на canvas и обновляем пару раз в секунду
function makeScreen(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, redraw(state) { g.clearRect(0, 0, w, h); draw(g, w, h, state); tex.needsUpdate = true; } };
}

const CYAN = '#7cf3ff', DIM = 'rgba(124,243,255,.35)';
const font = (px) => `600 ${px}px Unbounded, Manrope, sans-serif`;

const drawSpeed = (g, w, h, s) => {
  g.fillStyle = 'rgba(4,20,28,.92)'; g.fillRect(0, 0, w, h);
  g.strokeStyle = DIM; g.lineWidth = 2; g.strokeRect(6, 6, w - 12, h - 12);
  g.fillStyle = DIM; g.font = font(22); g.fillText('СКОРОСТЬ', 28, 48);
  g.fillStyle = CYAN; g.font = font(64);
  g.fillText(s.phase === 'tunnel' ? '> c' : `${s.beta.toFixed(2).replace('.', ',')} c`, 28, 126);
  // шкала
  const x0 = 28, x1 = w - 28, y = h - 46;
  g.strokeStyle = DIM; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
  for (let i = 0; i <= 10; i++) { const x = x0 + (x1 - x0) * i / 10; g.beginPath(); g.moveTo(x, y - (i % 5 ? 6 : 14)); g.lineTo(x, y); g.stroke(); }
  g.fillStyle = CYAN; g.fillRect(x0, y - 4, (x1 - x0) * Math.min(1, s.beta), 8);
};

const drawNav = (g, w, h, s) => {
  g.fillStyle = 'rgba(4,20,28,.92)'; g.fillRect(0, 0, w, h);
  g.strokeStyle = DIM; g.lineWidth = 2; g.strokeRect(6, 6, w - 12, h - 12);
  const cx = w / 2, cy = h / 2 + 8;
  g.strokeStyle = DIM;
  for (const r of [30, 62, 94]) { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); }
  g.beginPath(); g.moveTo(cx - 100, cy); g.lineTo(cx + 100, cy); g.moveTo(cx, cy - 100); g.lineTo(cx, cy + 100); g.stroke();
  // развёртка радара
  const a = s.t * 1.6;
  g.strokeStyle = CYAN; g.lineWidth = 3; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * 94, cy + Math.sin(a) * 94); g.stroke();
  g.fillStyle = CYAN;
  [[0.6, 40], [2.2, 75], [4.1, 55], [5.3, 88]].forEach(([ang, r]) => { g.beginPath(); g.arc(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, 4, 0, 7); g.fill(); });
  g.fillStyle = DIM; g.font = font(20); g.fillText(s.arrived ? 'АВРОРА' : 'КУРС', 24, 40);
};

const drawSys = (g, w, h, s) => {
  g.fillStyle = 'rgba(4,20,28,.92)'; g.fillRect(0, 0, w, h);
  g.strokeStyle = DIM; g.lineWidth = 2; g.strokeRect(6, 6, w - 12, h - 12);
  g.fillStyle = DIM; g.font = font(20); g.fillText('РЕАКТОР', 24, 40);
  const n = 12, bw = (w - 48) / n;
  for (let i = 0; i < n; i++) {
    const v = 0.25 + 0.6 * s.load * (0.7 + 0.3 * Math.sin(s.t * 3 + i * 1.7));
    g.fillStyle = i / n < s.load ? CYAN : DIM;
    g.fillRect(24 + i * bw + 3, h - 30 - v * (h - 90), bw - 6, v * (h - 90));
  }
};

export function makeCockpit() {
  const group = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x1b1f26, metalness: 0.55, roughness: 0.42 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x3a414d, metalness: 0.7, roughness: 0.3 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x07080a, roughness: 0.9 });

  // свет от экранов и мягкая заливка, светят только вблизи камеры.
  // Лампы живут в отдельной группе и никогда не исчезают из сцены: иначе при каждом
  // появлении кабины three.js перекомпилировал бы все материалы и кадр бы дёрнулся.
  const lights = new THREE.Group();
  const glow = new THREE.PointLight(0x58e6ff, 0, 3, 2);
  const fill = new THREE.PointLight(0x9fb4ff, 0, 4, 2);
  lights.add(glow, fill);

  const parts = { left: new THREE.Group(), right: new THREE.Group(), top: new THREE.Group(), dash: new THREE.Group() };
  Object.values(parts).forEach((p) => group.add(p));

  const screens = [makeScreen(512, 256, drawSys), makeScreen(512, 256, drawSpeed), makeScreen(512, 256, drawNav)];
  const screenMats = screens.map((s) => new THREE.MeshBasicMaterial({ map: s.tex, color: new THREE.Color(1.6, 1.6, 1.6), toneMapped: false }));

  let layoutKey = '';
  const disposeChildren = (g) => { while (g.children.length) { const c = g.children.pop(); c.geometry?.dispose(); } };

  // раскладка зависит от угла обзора и формата экрана: стойки должны стоять у краёв кадра
  const layout = (fov, aspect) => {
    const key = `${fov.toFixed(1)}|${aspect.toFixed(3)}`;
    if (key === layoutKey) return;
    layoutKey = key;
    Object.values(parts).forEach(disposeChildren);
    const H = Math.tan(THREE.MathUtils.degToRad(fov / 2)), W = H * aspect;
    const narrow = aspect < 0.9;
    const P = (sx, sy, z) => new THREE.Vector3(sx * W * -z, sy * H * -z, z);

    // стойки фонаря: снизу ближе к пилоту, вверху дальше, с изгибом
    const pillar = (s) => {
      const x0 = narrow ? 1.25 : 1.12, x1 = narrow ? 1.0 : 0.74;
      const curve = new THREE.CatmullRomCurve3([P(s * x0, -0.95, -0.7), P(s * (x0 - 0.12), 0.1, -0.92), P(s * x1, 1.25, -1.2)]);
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.055, 12, false), metal));
      // уплотнитель стекла и светлый кант по внутренней кромке
      const inner = new THREE.CatmullRomCurve3(curve.points.map((p) => p.clone().add(new THREE.Vector3(-s * 0.05, 0, -0.01))));
      g.add(new THREE.Mesh(new THREE.TubeGeometry(inner, 48, 0.012, 6, false), rubber));
      const edge = new THREE.CatmullRomCurve3(curve.points.map((p) => p.clone().add(new THREE.Vector3(-s * 0.03, 0, 0.03))));
      g.add(new THREE.Mesh(new THREE.TubeGeometry(edge, 48, 0.008, 6, false), trim));
      return g;
    };
    parts.left.add(pillar(-1));
    parts.right.add(pillar(1));

    // верхняя дуга фонаря
    const arc = new THREE.CatmullRomCurve3([P(-0.9, 1.12, -1.2), P(0, 0.98, -1.3), P(0.9, 1.12, -1.2)]);
    parts.top.add(new THREE.Mesh(new THREE.TubeGeometry(arc, 48, 0.05, 10, false), metal));

    // приборная панель: скошенный блок у нижнего края с тремя экранами
    const dw = W * 2.6 * 0.85, dz = -0.85;
    const shape = new THREE.Shape();
    shape.moveTo(-dw / 2, 0); shape.lineTo(dw / 2, 0); shape.lineTo(dw / 2 - 0.05, 0.12); shape.lineTo(-dw / 2 + 0.05, 0.12); shape.lineTo(-dw / 2, 0);
    const dashGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.35, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2 });
    const dash = new THREE.Mesh(dashGeo, metal);
    dash.position.set(0, -H * 0.85 * -dz - 0.12, dz - 0.35);
    dash.rotation.x = 0.18;
    parts.dash.add(dash);
    const top = dash.position.y + 0.12;
    const sw = narrow ? W * 0.55 * -dz : Math.min(0.32, W * 0.3 * -dz), sh = sw / 2;
    const xs = narrow ? [0] : [-sw * 1.15, 0, sw * 1.15];
    const which = narrow ? [1] : [0, 1, 2];
    xs.forEach((x, i) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), screenMats[which[i]]);
      m.position.set(x, top + sh * 0.42, dz + 0.02);
      m.rotation.x = -0.55;
      m.rotation.y = -x * 0.6;
      parts.dash.add(m);
      const bezel = new THREE.Mesh(new THREE.PlaneGeometry(sw * 1.06, sh * 1.1), rubber);
      bezel.position.copy(m.position).add(new THREE.Vector3(0, 0, -0.004));
      bezel.rotation.copy(m.rotation);
      parts.dash.add(bezel);
    });
    glow.position.set(0, top + 0.1, dz + 0.1);
    fill.position.set(0, 0.2, -0.3);
  };

  let reveal = 0, redrawT = 0, t = 0;
  return {
    group, lights,
    layout,
    // r: 0 — кабина за краями кадра, 1 — видна целиком; zoom: насколько расширен обзор относительно базового
    update(dt, { target, shake, beta, phase, arrived, zoom }) {
      t += dt;
      reveal += (target - reveal) * Math.min(1, dt * 2.2);
      const hide = 1 - reveal;
      group.visible = reveal > 0.01;
      if (!group.visible) { glow.intensity = 0; fill.intensity = 0; return; }
      // когда обзор в прыжке расширяется, кабину частично «отодвигаем», чтобы она не заползала в центр
      const k = Math.pow(zoom, 0.75);
      group.scale.set(k, k, 1);
      parts.left.position.x = -hide * 0.55;
      parts.right.position.x = hide * 0.55;
      parts.top.position.y = hide * 0.4;
      parts.dash.position.y = -hide * 0.45;
      // вибрация корпуса отдельно от камеры
      const v = shake * 0.004;
      group.position.set(Math.sin(t * 61) * v, Math.sin(t * 53 + 1) * v, 0);
      glow.intensity = (0.6 + beta * 1.4) * reveal;
      fill.intensity = 0.25 * reveal;
      redrawT -= dt;
      if (redrawT <= 0 && reveal > 0.2) {
        redrawT = 0.12;
        const st = { beta, phase, arrived, t, load: 0.35 + beta * 0.65 };
        screens.forEach((s) => s.redraw(st));
      }
    },
    get reveal() { return reveal; },
  };
}
