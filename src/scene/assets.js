// Загрузка текстур из public/tex (их готовит scripts/prepare-assets.py).
// Все текстуры читаются «как есть», без преобразования цвета: шейдеры сами
// переводят sRGB в линейный цвет, так запекание и рендер видят одинаковые значения.
import * as THREE from 'three';

export function createAssets(renderer) {
  const loader = new THREE.TextureLoader();
  const base = `${import.meta.env.BASE_URL}tex/`;
  const cache = new Map();
  const pending = [];
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  blank.needsUpdate = true;

  return {
    blank,
    // текстура возвращается сразу и заполняется после загрузки; запекание ждёт wait()
    get(name, { wrap = true, mips = true } = {}) {
      if (cache.has(name)) return cache.get(name);
      const file = name.includes('.') ? name : `${name}.webp`;
      let tex;
      const p = new Promise((resolve, reject) => {
        tex = loader.load(`${base}${file}`, resolve, undefined, () => reject(new Error(`Не загрузилась текстура ${file}`)));
      });
      tex.colorSpace = THREE.NoColorSpace;
      tex.wrapS = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.anisotropy = aniso;
      tex.generateMipmaps = mips;
      tex.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
      cache.set(name, tex);
      pending.push(p);
      return tex;
    },
    async wait(onProgress) {
      let done = 0;
      const n = pending.length;
      await Promise.all(pending.map((p) => p.then(() => onProgress?.(++done, n))));
    },
  };
}
