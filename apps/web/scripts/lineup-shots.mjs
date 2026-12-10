// تشكيلتي (D59): في الخطة زرار "تشكيلتي / المقترح"، و"تقييمي" بيرسم أماكنك الحقيقية. صور (فاتح وغامق) وتجربة في Chromium على البيانات الحقيقية.
// التشغيل: NODE_USE_ENV_PROXY=1 TOKEN=<توكن جهاز تجربة> LOCAL=apps/worker/public node apps/web/scripts/lineup-shots.mjs
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = process.env.BASE ?? 'https://fpl.flashoneg.com';
const LOCAL = process.env.LOCAL;
const OUT = process.env.OUT ?? 'docs/screenshots/my-lineup';
const TOKEN = process.env.TOKEN;
if (!TOKEN) throw new Error('محتاج TOKEN');
mkdirSync(OUT, { recursive: true });

// تشكيلتك الحقيقية من السيرفر: الأماكن 1–11 أساسي و12–15 بنش بالترتيب
const tv = await (await fetch(BASE + '/api/team', { headers: { authorization: `Bearer ${TOKEN}` } })).json();
const sq = [...tv.team.squad].sort((a, b) => a.position - b.position);
const realXi = sq.filter((s) => s.position <= 11).map((s) => s.name);
const realBench = sq.filter((s) => s.position > 11).map((s) => s.name);
const realCap = sq.find((s) => s.isCaptain)?.name;
const realVice = sq.find((s) => s.isVice)?.name;
const same = (a, b) => a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|');

const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const browser = await chromium.launch();
const errors = [];
const log = [`فريقك (ج${tv.team.event}): الكابتن ${realCap} · النايب ${realVice} · البنش ${realBench.join('، ')}`];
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
  const labels = (loc) => loc.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  const tagged = async (scope, t) => {
    const l = scope.locator(`:is([role=listitem],button[aria-label^="بدّل "]):has(span:text-is("${t}"))`);
    return (await labels(l)).map((x) => x.replace(/^بدّل /, ''));
  };

  // 1) الخطة: بتفتح على "تشكيلتي"
  await page.goto(origin + '/plan');
  const card = page.locator('section', { has: page.locator('[aria-label="الملعب"]') }).filter({ hasText: 'تشكيلتي' }).first();
  await card.waitFor({ timeout: 120_000 });
  const tab = (t) => card.locator('[role=tab]', { hasText: t });
  check((await tab('تشكيلتي').getAttribute('aria-selected')) === 'true', 'الخطة بتفتح على "تشكيلتي"');
  const xi = await labels(card.locator('[aria-label="الملعب"] [role=listitem]'));
  const bench = await labels(card.locator('[aria-label="البنش"] [role=listitem]'));
  check(same(xi, realXi), `تشكيلتي: نفس الـ 11 الأساسيين بتوعك (${xi.length})`);
  check(bench.join('|') === realBench.join('|'), `تشكيلتي: البنش بنفس ترتيبك (${bench.join('، ')})`);
  check((await tagged(card, 'C')).join() === realCap, `تشكيلتي: الكابتن ${realCap}`);
  check((await tagged(card, 'V')).join() === realVice, `تشكيلتي: النايب ${realVice}`);
  const pts = await card.locator('p', { hasText: 'تشكيلتك:' }).innerText();
  log.push(`${theme}: ${pts.replace(/\s+/g, ' ')}`);
  const moves = await page.locator('section', { hasText: /^التبديلات/ }).locator('li').count();
  const gone = await tagged(card, '↓');
  check(gone.length === moves, `↓ على اللي الخطة بتبيعهم (${gone.length} من ${moves}${gone.length ? ': ' + gone.join('، ') : ''})`);
  check((await card.locator('button:not([role=tab])').count()) === 0, 'للعرض بس (مفيش زراير غير التبويبين)');
  await card.evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -12));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/1-mine-${theme}.png` });

  // 2) المقترح: نفس اللي كان قبل كده، والجديد عليه ↑
  await tab('المقترح').click();
  check((await tab('المقترح').getAttribute('aria-selected')) === 'true', 'زرار "المقترح" اشتغل');
  const pxi = await card.locator('[aria-label="الملعب"] [role=listitem]').count();
  const pb = await card.locator('[aria-label="البنش"] [role=listitem]').count();
  check(pxi === 11 && pb === 4, `المقترح: ${pxi} أساسي و${pb} بنش`);
  const planCap = (await page.locator('label', { hasText: /^الكابتن: / }).first().innerText()).replace('الكابتن: ', '').trim();
  check((await tagged(card, 'C')).join() === planCap, `المقترح: الكابتن ${planCap} زي اللي في "اللي هتعمله"`);
  const ups = await tagged(card, '↑');
  check(ups.length === moves, `↑ على اللي هتشتريهم (${ups.length}${ups.length ? ': ' + ups.join('، ') : ''})`);
  log.push(`${theme}: ${(await card.locator('p', { hasText: 'المقترح:' }).first().innerText()).replace(/\s+/g, ' ')}`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/2-plan-${theme}.png` });

  // 3) "تقييمي": أماكنك الحقيقية
  await page.locator('nav a', { hasText: 'تقييمي' }).click();
  await page.waitForSelector('button[aria-label^="بدّل "]', { timeout: 120_000 });
  const pc = page.locator('section', { hasText: 'جرّب على الملعب' }).first();
  const rxi = (await labels(pc.locator('[aria-label="الملعب"] button'))).map((x) => x.replace(/^بدّل /, ''));
  const rb = (await labels(pc.locator('[aria-label="البنش"] button'))).map((x) => x.replace(/^بدّل /, ''));
  check(same(rxi, realXi), '"تقييمي": نفس الـ 11 الأساسيين بتوعك');
  check(rb.join('|') === realBench.join('|'), '"تقييمي": البنش بنفس ترتيبك');
  check((await tagged(pc, 'C')).join() === realCap && (await tagged(pc, 'V')).join() === realVice, '"تقييمي": الكابتن والنايب بتوعك');
  await pc.evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/3-rating-${theme}.png` });

  // 4) بدّل الكابتن: اللي دخل ياخد مكانه والشارة
  const sheet = page.locator('[role=dialog]');
  const capIdx = rxi.indexOf(realCap);
  await pc.locator(`[aria-label="الملعب"] button[aria-label="بدّل ${realCap}"]`).click();
  await sheet.locator('li button').first().waitFor({ timeout: 30_000 });
  await sheet.locator('li button:not([disabled])').first().click();
  await sheet.locator('footer button', { hasText: /تأكيد|أكّد برضو/ }).click();
  await page.waitForTimeout(800);
  const after = (await labels(pc.locator('[aria-label="الملعب"] button'))).map((x) => x.replace(/^بدّل /, ''));
  const newCap = (await tagged(pc, 'C')).join();
  check(newCap !== realCap && after[capIdx] === newCap, `بدّلت الكابتن: ${newCap} دخل مكانه وخد الشارة`);
  await pc.evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/4-rating-swap-${theme}.png` });
  await pc.locator('button', { hasText: 'رجّع فريقي' }).click();
  await page.waitForTimeout(500);
  check((await tagged(pc, 'C')).join() === realCap, 'رجّع فريقي: الكابتن رجع');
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
