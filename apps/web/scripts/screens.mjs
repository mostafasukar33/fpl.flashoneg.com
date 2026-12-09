// Screenshots للموبايل: 390×844 و deviceScaleFactor 2 (من غير preset أيفون).
// التشغيل: BASE=https://... TOKEN=... OUT=dir SCALE=2 node apps/web/scripts/screens.mjs
// TOKEN اختياري: لو موجود الشاشات بتتصور بجهاز متسجل، والـ onboarding دايمًا بجهاز جديد من غير تسجيل.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = process.env.BASE ?? 'http://localhost:8787';
const OUT = process.env.OUT ?? 'screenshots';
const SCALE = Number(process.env.SCALE ?? 2);
const TEAM = process.env.TEAM ?? '3502303';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const ctxOpts = { viewport: { width: 390, height: 844 }, deviceScaleFactor: SCALE, locale: 'ar-EG', timezoneId: 'Africa/Cairo', serviceWorkers: 'block' };
const errors = [];

async function shot(page, name) {
  await page.waitForTimeout(600);
  // اللي بيظهر على الشاشة (390×844) زي الموبايل بالظبط
  await page.screenshot({ path: `${OUT}/${name}.png` });
  // والصفحة كلها، من غير التاب بار الثابت عشان ميطلعش في النص
  await page.addStyleTag({ content: 'nav{display:none!important}' });
  await page.screenshot({ path: `${OUT}/${name}-full.png`, fullPage: true });
  await page.evaluate(() => document.querySelectorAll('style').forEach((s) => s.textContent?.includes('nav{display:none') && s.remove()));
  console.log('saved', name);
}

// 1) Onboarding: جهاز جديد، بنكتب الـ Team ID ونستنى المعاينة (من غير ما نسجّل)
{
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`onboarding: ${e.message}`));
  await page.goto(BASE + '/');
  await page.waitForURL('**/onboarding');
  await page.fill('input[inputmode=numeric]', TEAM);
  await page.waitForSelector('text=ده فريقي، كمّل');
  await page.waitForTimeout(1500);
  await shot(page, '1-onboarding');
  await ctx.close();
}

if (process.env.TOKEN) {
  const ctx = await browser.newContext(ctxOpts);
  await ctx.addInitScript((t) => {
    localStorage.setItem('fpl.token', t);
  }, process.env.TOKEN);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`app: ${e.message}`));
  // سكريبت Cloudflare Web Analytics اللي الزون بيحقنه: الـ CSP بيمنعه عن قصد
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('cloudflareinsights') && errors.push(`console: ${m.text()}`));

  await page.goto(BASE + '/');
  await page.waitForSelector('text=فريقي بالأرقام', { timeout: 60_000 });
  await shot(page, '2-home');

  await page.goto(BASE + '/settings');
  await page.waitForSelector('text=أنواع الإشعارات');
  await page.waitForTimeout(1200);
  await shot(page, '3-settings');

  await page.goto(BASE + '/inbox');
  await page.waitForSelector('main h1');
  await page.waitForTimeout(1200);
  const first = page.locator('li[id^=n] button').first();
  if (await first.count()) await first.click();
  await shot(page, '4-inbox');

  await page.goto(BASE + '/status');
  await page.waitForSelector('text=آخر التشغيلات');
  await shot(page, '5-status');

  // المرحلة 2: الخطة (بتتحسب على الموبايل في Web Worker)
  await page.goto(BASE + '/plan');
  await page.waitForSelector('text=الكابتن', { timeout: 90_000 });
  await shot(page, '6-plan');
  const chips = page.locator('text=الشيبس');
  if (await chips.count()) {
    await chips.first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/7-chips.png` });
    console.log('saved', '7-chips');
  }

  await page.goto(BASE + '/planner');
  await page.waitForSelector('text=فريقك في الجولة', { timeout: 90_000 });
  await page.locator('button:has-text("بدّل")').first().click();
  await page.waitForTimeout(400);
  const cand = page.locator('ul.max-h-80 li button').first();
  if (await cand.count()) await cand.click();
  await page.waitForTimeout(1500);
  await shot(page, '8-planner');
  await page.locator('text=امسح الكل').click();

  await page.goto(BASE + '/model');
  await page.waitForSelector('text=المقارنة', { timeout: 120_000 });
  await shot(page, '9-model');

  // المرحلة 3: لايف والدوري
  await page.goto(BASE + '/live');
  await page.waitForSelector('text=التشكيلة', { timeout: 90_000 });
  await shot(page, '10-live');
  await page.goto(BASE + '/league');
  await page.waitForSelector('text=الكباتن في الدوري', { timeout: 90_000 });
  await page.locator('tbody tr').nth(1).click();
  await page.waitForTimeout(300);
  await shot(page, '11-league');
  await page.goto(BASE + '/more');
  await page.waitForSelector('text=دقة الموديل');
  await shot(page, '12-more');
  // المرحلة 4: التحليل
  await page.goto(BASE + '/fdr');
  await page.waitForSelector('table td', { timeout: 30000 });
  await shot(page, '13-fdr');
  await page.goto(BASE + '/players');
  await page.waitForSelector('text=لاعب', { timeout: 30000 });
  await page.waitForSelector('li button[aria-label="قارن"]');
  const cmp = page.locator('li button[aria-label="قارن"]');
  await cmp.nth(0).click();
  await cmp.nth(1).click();
  await shot(page, '14-players');
  await page.locator('li button.text-start').first().click();
  await page.waitForSelector('text=آخر الجولات');
  await page.waitForSelector('table tbody tr', { timeout: 30000 });
  await shot(page, '15-player');
  await page.goto(BASE + '/compare?ids=' + (await page.evaluate(() => JSON.parse(localStorage.getItem('fpl.compare') ?? '[]').join(','))));
  await page.waitForSelector('text=متوقع 6 جولات', { timeout: 30000 });
  await shot(page, '16-compare');
  await page.goto(BASE + '/prices');
  await page.waitForSelector('text=هيغلى', { timeout: 30000 });
  await shot(page, '17-prices');
  // المرحلة 5
  await page.goto(BASE + '/season');
  await page.waitForSelector('text=نقط الكابتن', { timeout: 60000 });
  await page.waitForSelector('text=تقويم الشيبس');
  await page.locator('svg[aria-label="نقط كل جولة مقارنة بالمتوسط"] g').nth(5).click();
  await shot(page, '18-season');
  await page.goto(BASE + '/install');
  await page.waitForSelector('text=شغّل الإشعارات');
  await shot(page, '19-install');
  await ctx.close();
}

await browser.close();
if (errors.length) {
  console.log('ERRORS:\n' + errors.join('\n'));
  process.exitCode = 1;
}
