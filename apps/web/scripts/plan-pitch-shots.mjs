// الملعب في الخطة (D59): صور (فاتح وغامق) وتجربة في Chromium على البيانات الحقيقية، و"تقييمي" لسه شغال.
// التشغيل: NODE_USE_ENV_PROXY=1 TOKEN=<توكن جهاز تجربة> LOCAL=apps/worker/public node apps/web/scripts/plan-pitch-shots.mjs
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = process.env.BASE ?? 'https://fpl.flashoneg.com';
const LOCAL = process.env.LOCAL;
const OUT = process.env.OUT ?? 'docs/screenshots/plan-pitch';
const TOKEN = process.env.TOKEN;
if (!TOKEN) throw new Error('محتاج TOKEN');
mkdirSync(OUT, { recursive: true });

const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const browser = await chromium.launch();
const errors = [];
const log = [];
const check = (ok, what) => {
  log.push(`${ok ? '✓' : '✗'} ${what}`);
  if (!ok) errors.push(`فشل: ${what}`);
};

async function run(theme) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ar-EG', timezoneId: 'Africa/Cairo', serviceWorkers: 'block', colorScheme: theme });
  await ctx.addInitScript(([t, th]) => {
    localStorage.setItem('fpl.token', t);
    localStorage.setItem('theme', th);
  }, [TOKEN, theme]);
  if (LOCAL) {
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

  // 1) الخطة: كارت التشكيلة على الملعب
  await page.goto(origin + '/plan');
  const card = page.locator('section', { has: page.locator('[aria-label="الملعب"]') }).filter({ hasText: 'التشكيلة' }).first();
  await card.waitFor({ timeout: 120_000 });
  const xi = await card.locator('[aria-label="الملعب"] [role=listitem]').count();
  const bench = await card.locator('[aria-label="البنش"] [role=listitem]').count();
  check(xi === 11 && bench === 4, `التشكيلة على الملعب: ${xi} أساسي و${bench} بنش`);
  check((await card.locator('text=/^C$/').count()) === 1 && (await card.locator('text=/^V$/').count()) === 1, 'الكابتن C والنايب V');
  check((await card.locator('button:not([role=tab])').count()) === 0, 'للعرض بس (مفيش زراير تبديل غير تبويبين تشكيلتي/المقترح)');
  log.push(`${theme}: ${(await card.locator('text=/التشكيل \\d-\\d-\\d/').innerText()).split('·')[0].trim()}`);
  await card.evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -12));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/1-plan-${theme}.png` });
  // فريق الفري هيت (لو الخطة شايفاه الجولة دي)
  const fh = page.locator('section', { has: page.locator('[aria-label="الملعب"]') }).filter({ hasText: /فريق (الفري هيت|الوايلد كارد)/ });
  if (await fh.count()) {
    check((await fh.first().locator('[aria-label="الملعب"] [role=listitem]').count()) === 11, 'فريق الفري هيت على الملعب');
    await fh.first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/2-chip-${theme}.png` });
  } else log.push(`${theme}: مفيش كارت فري هيت/وايلد كارد الجولة دي (الخطة مش شايفاه)`);

  // 2) "تقييمي" لسه شغال بنفس الرسمة
  await page.locator('nav a', { hasText: 'تقييمي' }).click();
  await page.waitForSelector('button[aria-label^="بدّل "]', { timeout: 120_000 });
  check((await page.locator('button[aria-label^="بدّل "]').count()) === 15, '"تقييمي": 15 لاعب على الملعب');
  await page.locator('button[aria-label^="بدّل "]:has(span:text-is("!"))').first().click();
  await page.locator('[role=dialog] li button').first().waitFor({ timeout: 30_000 });
  check((await page.locator('[role=dialog] li button').first().innerText()).includes('اقتراحي'), '"تقييمي": اللوحة واقتراحي الأول');
  await page.keyboard.press('Escape');
  const pc = page.locator('section', { hasText: 'جرّب على الملعب' }).first();
  await pc.evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/3-rating-${theme}.png` });
  await ctx.close();
}

try {
  await run('dark');
  await run('light');
} catch (e) {
  errors.push('EXC ' + e.message.split('\n')[0]);
}
await browser.close();
console.log(log.join('\n'));
console.log(JSON.stringify({ errors }, null, 1));
