// توليد أيقونات الـ PWA (PNG) من SVG بـ Chromium. التشغيل: node apps/web/scripts/icons.mjs
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // Playwright متنزّل global في البيئة
import { writeFileSync, mkdirSync } from 'node:fs';

const out = new URL('../public/icons/', import.meta.url);
mkdirSync(out, { recursive: true });

// هوية خاصة بينا: مربع داكن، ودايرة بتدرّج أخضر/سماوي، وسهم صاعد. من غير أي لوجو رسمي.
const art = (pad) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#34d399"/><stop offset="1" stop-color="#22d3ee"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" fill="#0b0f14"/>
  <g transform="translate(${pad} ${pad}) scale(${(512 - 2 * pad) / 512})">
    <circle cx="256" cy="256" r="200" fill="url(#g)"/>
    <path d="M150 318 L222 246 L268 286 L362 192" fill="none" stroke="#0b0f14" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M300 186 L370 186 L370 256" fill="none" stroke="#0b0f14" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
</svg>`;

const browser = await chromium.launch();
const page = await browser.newPage();
const shots = [
  ['icon-192.png', 192, 24],
  ['icon-512.png', 512, 24],
  ['maskable-512.png', 512, 80], // المحتوى جوه منطقة الأمان (80%)
  ['maskable-192.png', 192, 80],
  ['apple-touch-icon-180.png', 180, 40],
  ['badge-96.png', 96, 0],
];
for (const [name, size, pad] of shots) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0">${art(pad).replace('width="512" height="512"', `width="${size}" height="${size}"`)}</body></html>`);
  writeFileSync(new URL(name, out), await page.screenshot({ type: 'png', omitBackground: false }));
}
writeFileSync(new URL('icon.svg', out), art(24));
await browser.close();
console.log('icons ok');
