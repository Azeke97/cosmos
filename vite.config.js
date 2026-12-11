import { defineConfig } from 'vite';

// Обычная сборка (`npm run build`) кладёт Three.js, Lenis и postprocessing внутрь бандла.
// Сборка `npm run build:cdn` грузит их с jsDelivr через import map: так страницу
// можно разместить там, где разрешены только скрипты с CDN.
const CDN = {
  three: 'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js',
  'three/addons/': 'https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/',
  lenis: 'https://cdn.jsdelivr.net/npm/lenis@1.3.30/dist/lenis.mjs',
  postprocessing: 'https://cdn.jsdelivr.net/npm/postprocessing@6.39.6/build/index.js',
};

export default defineConfig(({ mode }) => {
  const cdn = mode === 'cdn';
  return {
    base: './',
    // свои порты, чтобы не пересекаться с другими проектами
    server: { port: 5180, strictPort: true },
    preview: { port: 4180, strictPort: true },
    build: {
      outDir: cdn ? 'dist-cdn' : 'dist',
      chunkSizeWarningLimit: 900,
      rollupOptions: cdn ? { external: (id) => id === 'three' || id.startsWith('three/addons/') || id === 'lenis' || id === 'postprocessing' } : {},
    },
    plugins: cdn ? [{
      name: 'cdn-importmap',
      transformIndexHtml: () => [{ tag: 'script', attrs: { type: 'importmap' }, children: JSON.stringify({ imports: CDN }), injectTo: 'head-prepend' }],
    }] : [],
  };
});
