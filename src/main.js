import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import './style.css';
import { PLANETS, JUMP, ARRIVAL } from './content.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mobile = innerWidth < 760 || matchMedia('(pointer: coarse)').matches;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// --- секции маршрута из данных
const TINT = { lava: '#ff8a4a', terra: '#7cc4ff', desert: '#f0a070', belt: '#c9c0b8', gas: '#ffd7a8', frozen: '#cfe3ff' };
$('route').outerHTML = PLANETS.map((p) => `
  <section class="stop ${p.side === 'L' ? 'r' : ''}" id="${esc(p.id)}" data-name="${esc(p.title)}">
    <div class="card rv">
      <span class="tag" style="--t:${p.id === 'nerey' ? '#7fb0ff' : TINT[p.type]}">${esc(p.tag)}</span>
      <h2>${esc(p.title)}</h2>
      <p>${esc(p.text)}</p>
      <dl>${p.facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    </div>
  </section>`).join('');

const stops = [...document.querySelectorAll('.stop')];
$('dots').innerHTML = stops.map((s) => `<li><a href="#${s.id}" aria-label="${esc(s.dataset.name)}"></a></li>`).join('');
const dots = [...document.querySelectorAll('.dots a')];

// --- появление текста
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.15 });
document.querySelectorAll('.rv').forEach((el) => io.observe(el));

// --- плавная прокрутка
const lenis = reduce ? null : new Lenis({ autoRaf: false, lerp: 0.08, wheelMultiplier: 0.9 });
if (import.meta.env.DEV) window.__go = (i) => { const s = stops[i]; const y = s.offsetTop + s.offsetHeight / 2 - innerHeight / 2; if (lenis) lenis.scrollTo(y, { immediate: true }); else scrollTo(0, y); return s.id; };
document.querySelectorAll('a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => {
  const t = document.querySelector(a.getAttribute('href'));
  if (!t) return;
  e.preventDefault();
  if (lenis) lenis.scrollTo(t, { duration: 2.4 }); else t.scrollIntoView();
}));

// дробный номер остановки по центру экрана
let centers = [];
const measure = () => { centers = stops.map((s) => s.offsetTop + s.offsetHeight / 2); };
measure();
// после загрузки шрифтов высота секций может чуть измениться: пересчитываем, чтобы камера не прыгала
document.fonts?.ready.then(measure);
addEventListener('load', measure);
const stopK = () => {
  const v = scrollY + innerHeight / 2;
  if (v <= centers[0]) return 0;
  for (let i = 0; i < centers.length - 1; i++) if (v < centers[i + 1]) return i + (v - centers[i]) / (centers[i + 1] - centers[i]);
  return centers.length - 1;
};

const ly = $('ly'), bar = $('bar'), where = $('where');
const fmt = (n) => n < 1e3 ? `${Math.round(n)} св. лет` : n < 1e6 ? `${(n / 1e3).toFixed(1).replace('.', ',')} тыс. св. лет` : `${(n / 1e6).toFixed(2).replace('.', ',')} млн св. лет`;
let lastStop = -1;
const hud = (kk, r = {}) => {
  const p = kk / (stops.length - 1);
  bar.style.transform = `scaleX(${p.toFixed(4)})`;
  const home = p * p * 31000;
  // расстояние: дома — по маршруту, в прыжке растёт, после выхода — до Авроры
  let dist = home;
  if (r.seqT >= 0) {
    const x = Math.min(1, Math.max(0, (r.seqT - JUMP.charge) / (JUMP.exit - JUMP.charge)));
    dist = r.arrived ? 4.2e6 * (1 - x ** 3) + home * x ** 3 : home + 4.2e6 * x ** 3;
    if (r.seqT >= JUMP.exit) dist = r.arrived ? 4.2e6 : home;
  } else if (r.arrived) dist = 4.2e6;
  const lyText = fmt(dist);
  if (ly.textContent !== lyText) ly.textContent = lyText;
  if (r.arrived && r.seqT < 0) { where.textContent = ARRIVAL.title; lastStop = -1; return; }
  const s = Math.round(kk);
  if (s !== lastStop) {
    lastStop = s;
    where.textContent = stops[s].dataset.name;
    dots.forEach((d, i) => d.classList.toggle('on', i === s));
  }
};

let mx = 0, my = 0;
addEventListener('pointermove', (e) => { mx = e.clientX / innerWidth * 2 - 1; my = e.clientY / innerHeight * 2 - 1; }, { passive: true });

// --- гиперпрыжок
let world = null;
const flash = $('flash'), jui = $('jui'), jphase = $('jphase'), jspeed = $('jspeed'), arrive = $('arrive');

$('arrive').innerHTML = `
  <span class="tag" style="--t:#c9a6ff">${esc(ARRIVAL.tag)}</span>
  <h2>${esc(ARRIVAL.title)}</h2>
  <p>${esc(ARRIVAL.text)}</p>
  <dl>${ARRIVAL.facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
  <div class="row"><button class="btn" id="back" type="button">Вернуться домой</button></div>`;

arrive.inert = true;
const PHASES = { charge: 'Зарядка двигателя', accel: 'Разгон', tunnel: 'Гиперпространство', exit: 'Выход из прыжка' };
const lockScroll = (on) => { if (lenis) { if (on) lenis.stop(); else lenis.start(); } document.documentElement.style.overflow = on ? 'hidden' : ''; };

const startJump = () => {
  if (!world) { flash.classList.add('on'); setTimeout(() => flash.classList.remove('on'), 200); return; }
  if (!world.jump()) return;
  document.body.classList.add('jumping');
  arrive.classList.remove('on'); arrive.inert = true;
  jui.classList.add('on');
  lockScroll(true);
};
$('go').addEventListener('click', startJump);
$('back').addEventListener('click', startJump);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && world?.arrived && !world.jumping) startJump(); });

const onWorldEvent = (type, arrived) => {
  if (type === 'exit') {
    flash.classList.add('on');
    setTimeout(() => flash.classList.remove('on'), 140);
  }
  if (type === 'done') {
    jui.classList.remove('on');
    if (arrived) {
      arrive.classList.add('on'); arrive.inert = false;
      $('back').focus({ preventScroll: true });
    } else {
      document.body.classList.remove('jumping');
      lockScroll(false);
      $('go').focus({ preventScroll: true });
    }
  }
};
const fmtBeta = (b, phase) => phase === 'tunnel' ? 'скорость вне шкалы' : phase === 'exit' ? `торможение · ${b.toFixed(2).replace('.', ',')} c` : `${b.toFixed(2).replace('.', ',')} c`;
const jumpHud = (r) => {
  if (r.seqT < 0) return;
  jphase.textContent = PHASES[r.phase] ?? '';
  jspeed.textContent = fmtBeta(r.beta, r.phase);
};

addEventListener('resize', () => { measure(); world?.resize(); });

// --- 3D-сцена загружается отдельным чанком, текст уже на экране
const loader = $('loader');
const start = async () => {
  try {
    const { createWorld } = await import('./scene/world.js');
    world = createWorld($('gl'), { mobile, reduce });
    world.onEvent = onWorldEvent;
    if (import.meta.env.DEV) window.__world = world;
    const txt = $('loadtxt');
    txt.textContent = 'Создаём планеты…';
    txt.textContent = 'Загружаем снимки телескопов…';
    await world.warmup((i, n, stage) => {
      txt.textContent = stage === 'load' ? `Загружаем снимки телескопов: ${Math.round(i / n * 100)}%` : `Создаём планеты: ${Math.round(i / n * 100)}%`;
    });
  } catch (err) {
    console.error(err);
    document.body.classList.add('nogl');
    world = null;
  }
  loader.classList.add('done');
};
start();

let last = performance.now(), cmx = 0, cmy = 0;
const loop = (now) => {
  const dt = Math.min((now - last) / 1000, 0.05); last = now;
  lenis?.raf(now);
  cmx += (mx - cmx) * dt * 2; cmy += (my - cmy) * dt * 2;
  const k = stopK();
  if (world) {
    world.setPointer(cmx, cmy);
    const r = world.frame(dt, k);
    hud(r.kk, r);
    jumpHud(r);
  } else hud(k);
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);
