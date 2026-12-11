// Запекание процедурных шейдеров в текстуры один раз при загрузке.
// Рисуем полосами и отдаём кадр браузеру между полосами: страница не замирает,
// а слабая видеокарта не ловит таймаут драйвера.
import * as THREE from 'three';
import { BAKE_VERT, bakeFrag } from '../shaders/planets.js';

// уступаем поток браузеру между полосами; не через requestAnimationFrame,
// потому что в фоновой вкладке он почти останавливается и загрузка тянулась бы минутами
const nextFrame = (gl) => new Promise((r) => { gl.flush(); setTimeout(r, 0); });

export function createBaker(renderer, { mobile }) {
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  scene.add(quad);
  const jobs = [];

  const target = (w, h) => {
    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping,
    });
    rt.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return rt;
  };

  const draw = async (material, rt) => {
    quad.material = material;
    const strips = Math.max(2, Math.round(rt.height / (mobile ? 128 : 256)));
    const sh = Math.ceil(rt.height / strips);
    const prev = renderer.getRenderTarget();
    for (let i = 0; i < strips; i++) {
      rt.scissor.set(0, i * sh, rt.width, sh);
      rt.scissorTest = true;
      renderer.setRenderTarget(rt);
      renderer.render(scene, cam);
      renderer.setRenderTarget(prev);
      await nextFrame(renderer.getContext());
    }
    // мип-уровни three.js пересобирает после каждого render() в цель,
    // так что после последней полосы они уже готовы для всей текстуры
    rt.scissorTest = false;
    material.dispose();
  };

  return {
    // запечь поверхность планеты: возвращает { A, B } (B только если нужен)
    surface(type, uniforms, size, needsB, hasMap = false) {
      const out = { A: target(size, size / 2), B: needsB ? target(size, size / 2) : null };
      jobs.push(async () => {
        for (const [pass, rt] of [[0, out.A], [1, out.B]]) {
          if (!rt) continue;
          await draw(new THREE.ShaderMaterial({ uniforms, defines: { PASS: pass, OCT: mobile ? 5 : 6 }, vertexShader: BAKE_VERT, fragmentShader: bakeFrag(type, hasMap) }), rt);
        }
      });
      return out;
    },
    // запечь произвольный 2D-шейдер (туманности)
    flat(fragmentShader, uniforms, size) {
      const rt = target(size, size);
      rt.texture.wrapS = THREE.ClampToEdgeWrapping;
      jobs.push(() => draw(new THREE.ShaderMaterial({ uniforms, defines: { OCT: 6 }, vertexShader: BAKE_VERT, fragmentShader }), rt));
      return rt.texture;
    },
    get count() { return jobs.length; },
    async run(onProgress) {
      for (let i = 0; i < jobs.length; i++) { await jobs[i](); onProgress?.(i + 1, jobs.length); }
      jobs.length = 0;
      quad.geometry.dispose();
    },
  };
}
