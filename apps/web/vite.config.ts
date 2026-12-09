import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';

const VERSION = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);

/** يطلّع sw.js بقايمة الملفات اللي تتحفظ offline ورقم النسخة (من غير مكتبات) */
function serviceWorker(): Plugin {
  return {
    name: 'fpl-sw',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle)
        .filter((f) => !f.endsWith('.map') && !/cyrillic|vietnamese|greek|\.woff$/.test(f))
        // HiGHS (الـ MILP) كبير: مش في التحميل المسبق، بيتحمل لما شاشة الخطة تتفتح ويتحفظ بعدها (D33)
        .filter((f) => !/highs/i.test(f))
        .map((f) => (f === 'index.html' ? '/' : `/${f}`));
      const precache = [...files, '/theme.js', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/badge-96.png', '/icons/apple-touch-icon-180.png'];
      const src = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8')
        .replace('__VERSION__', VERSION)
        .replace('__PRECACHE__', JSON.stringify(precache));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: src });
    },
  };
}

export default defineConfig({
  plugins: [preact(), tailwindcss(), serviceWorker()],
  define: { __APP_VERSION__: JSON.stringify(VERSION) },
  build: {
    outDir: '../worker/public',
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 0,
  },
  // الـ worker بصيغة ES عشان HiGHS يتحمل لوحده عند الطلب (code splitting)
  worker: { format: 'es' },
  server: { proxy: { '/api': 'http://localhost:8787' } },
});
