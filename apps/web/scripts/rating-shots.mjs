// تقييم الفريق: صور الشاشة (فاتح وغامق) وقياس السرعة في Chromium، على البيانات الحقيقية.
// التشغيل: TOKEN=<توكن جهاز تجربة> OUT=docs/screenshots/rating node apps/web/scripts/rating-shots.mjs
// BASE: الموقع (الافتراضي المنشور). LOCAL=apps/worker/public: يقدّم الملفات المبنية من الجهاز، و/api بيروح للموقع (قبل النشر).
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = process.env.BASE ?? 'https://fpl.flashoneg.com';
const LOCAL = process.env.LOCAL;
const OUT = process.env.OUT ?? 'docs/screenshots/rating';
const TOKEN = process.env.TOKEN;
const OTHER = process.env.OTHER ?? '6359235';
if (!TOKEN) throw new Error('محتاج TOKEN');
mkdirSync(OUT, { recursive: true });

const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const browser = await chromium.launch();
const errors = [];
const timings = [];

async function run(theme, scale) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: scale, locale: 'ar-EG', timezoneId: 'Africa/Cairo', serviceWorkers: 'block', colorScheme: theme });
  await ctx.addInitScript(([t, th]) => {
    localStorage.setItem('fpl.token', t);
    localStorage.setItem('theme', th);
  }, [TOKEN, theme]);
  if (LOCAL) {
    // الملفات من الجهاز، والـ /api من الموقع (عن طريق node عشان الـ proxy بتاع الحاوية)
    await ctx.route('**/*', async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname.startsWith('/api/')) {
        const r = await fetch(BASE + u.pathname + u.search, { method: route.request().method(), headers: { authorization: `Bearer ${TOKEN}` }, body: route.request().postData() ?? undefined });
        return route.fulfill({ status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? 'application/json' }, body: Buffer.from(await r.arrayBuffer()) });
      }
      let f = join(LOCAL, u.pathname);
      if (u.pathname === '/' || !existsSync(f) || !extname(f)) f = join(LOCAL, 'index.html');
      return route.fulfill({ status: 200, headers: { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' }, body: readFileSync(f) });
    });
  }
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${theme}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('cloudflareinsights') && errors.push(`${theme} console: ${m.text()}`));
  const origin = LOCAL ? 'http://app.local' : BASE;

  const shot = async (name) => {
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/${name}-${theme}.png` });
    await page.addStyleTag({ content: 'nav{display:none!important}' });
    await page.screenshot({ path: `${OUT}/${name}-${theme}-full.png`, fullPage: true });
    console.log('saved', name, theme);
  };

  // 1) شاشة التقييم لفريقك: الوقت من فتح الصفحة لحد ما الرقم يظهر (التحميل + الحسبة في الـ worker)
  for (let k = 0; k < (theme === 'dark' ? 3 : 1); k++) {
    const t0 = Date.now();
    await page.goto(origin + '/rating');
    await page.waitForSelector('text=الخطوط', { timeout: 120_000 });
    const total = Date.now() - t0;
    const ms = await page.locator('text=اتحسب على موبايلك').innerText();
    timings.push({ theme, run: k + 1, page: total, worker: ms });
  }
  await shot('1-rating');
  // 2) فريق تاني بالـ Team ID
  await page.goto(origin + `/rating?id=${OTHER}`);
  await page.waitForSelector('text=الخطوط', { timeout: 120_000 });
  await shot('2-other');
  // 3) الكارت في الرئيسية
  await page.goto(origin + '/');
  await page.waitForSelector('text=تقييم الفريق', { timeout: 60_000 });
  await page.locator('text=تقييم الفريق').first().scrollIntoViewIfNeeded();
  await page.waitForSelector('text=/100', { timeout: 120_000 });
  await page.screenshot({ path: `${OUT}/3-home-card-${theme}.png` });
  console.log('saved home', theme);
  await ctx.close();
}

await run('dark', 2);
await run('light', 2);
await browser.close();
console.log(JSON.stringify({ timings, errors }, null, 1));
