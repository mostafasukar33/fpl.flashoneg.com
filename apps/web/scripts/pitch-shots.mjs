// "تقييمي": التجربة على الملعب (D57). صور (فاتح وغامق) وتجربة الخطوات كلها في Chromium على البيانات الحقيقية.
// التشغيل: NODE_USE_ENV_PROXY=1 TOKEN=<توكن جهاز تجربة> LOCAL=apps/worker/public node apps/web/scripts/pitch-shots.mjs
// LOCAL: الملفات المبنية من الجهاز، و/api بيروح للموقع (قبل النشر). من غير LOCAL: الموقع المنشور.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = process.env.BASE ?? 'https://fpl.flashoneg.com';
const LOCAL = process.env.LOCAL;
const OUT = process.env.OUT ?? 'docs/screenshots/rating';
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
  const shot = async (name, el) => {
    await page.waitForTimeout(400);
    if (el) await el.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/${name}-${theme}.png` });
    console.log('saved', name, theme);
  };
  const pitchCard = page.locator('section', { hasText: 'جرّب على الملعب' }).first();
  const sheet = page.locator('[role=dialog]');

  // 1) التبويب "تقييمي" من الرئيسية
  await page.goto(origin + '/');
  await page.locator('nav a', { hasText: 'تقييمي' }).click();
  const t0 = Date.now();
  await page.waitForSelector('button[aria-label^="بدّل "]', { timeout: 120_000 });
  const openMs = Date.now() - t0;
  check(new URL(page.url()).pathname === '/rating', 'التبويب "تقييمي" بيفتح /rating');
  check((await page.locator('nav a[href="/rating"]').getAttribute('class')).includes('text-brand'), 'التبويب منوّر');
  const spots = await page.locator('button[aria-label^="بدّل "]').count();
  check(spots === 15, `الملعب فيه 15 لاعب (${spots})`);
  const real = await page.locator('section').first().locator('.text-4xl').innerText();
  log.push(`التقييم الحقيقي ${real}، والملعب ظهر بعد ${openMs}ms`);
  // الصورة الأولى: الملعب من فوقه
  await pitchCard.evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -12));
  await shot('7-pitch');

  if (theme === 'dark') {
    // 1ب) لاعب فلوسك مش هتكفيه: يعرّفك ويخليك تأكد برضو، والبنك بالسالب
    const att = page.locator('button[aria-label^="بدّل "]:not(:has(span:text-is("!"))):not(:has(span:text-is("↑")))');
    let found = false;
    for (let k = (await att.count()) - 1; k >= 0 && !found; k--) {
      await att.nth(k).click();
      await sheet.locator('li button').first().waitFor({ timeout: 30_000 });
      const over = sheet.locator('li button:has-text("ناقصك")');
      if (await over.count()) {
        found = true;
        await over.first().click();
        await sheet.locator('text=فلوسك مش هتكفي: ناقصك').last().waitFor();
        check(await sheet.locator('footer button', { hasText: 'أكّد برضو' }).isVisible(), 'لاعب فلوسك مش هتكفيه: "أكّد برضو" والتحذير');
        await shot('11-over');
        await sheet.locator('footer button', { hasText: 'أكّد برضو' }).click();
        await pitchCard.locator('text=البنك بالسالب').waitFor({ timeout: 10_000 });
        check(true, 'البنك بالسالب ظاهر بالأحمر');
      } else await sheet.locator('button[aria-label="اقفل"]').click();
    }
    check(found, 'لقيت لاعب أقوى فلوسك مش هتكفيه');
  }
  // 2) لاعب أصفر (نقطة ضعف): البدايل واقتراحي الأول
  const weak = page.locator('button[aria-label^="بدّل "]:has(span:text-is("!"))');
  const weakCount = await weak.count();
  check(weakCount > 0, `فيه نقط ضعف صفرا على الملعب (${weakCount})`);
  const weakName = (await weak.first().getAttribute('aria-label')).replace('بدّل ', '');
  const t1 = Date.now();
  await weak.first().click();
  await sheet.locator('li button').first().waitFor({ timeout: 30_000 });
  log.push(`البدايل لـ ${weakName} ظهرت في ${Date.now() - t1}ms`);
  const firstTxt = await sheet.locator('li button').first().innerText();
  check(firstTxt.includes('اقتراحي'), `أول بديل هو اقتراحي: ${firstTxt.replace(/\s+/g, ' ')}`);
  check(await sheet.locator('text=أحسن البدايل في فلوسك').isVisible(), 'فيه "أحسن البدايل في فلوسك"');
  const overN = await sheet.locator('text=ناقصك').count();
  log.push(`لعيبة أقوى وفلوسك مش هتكفيهم: ${overN}`);
  await shot('8-sheet');

  // 3) اختار الاقتراح: التقييم الجديد وزرار التأكيد
  await sheet.locator('li button').first().click();
  await sheet.locator('text=تقييمك هيبقى').waitFor();
  const preview = (await sheet.locator('footer p').first().innerText()).replace(/\s+/g, ' ');
  log.push(`قبل التأكيد: ${preview}`);
  await shot('9-choice');
  await sheet.locator('footer button', { hasText: /تأكيد|أكّد برضو/ }).click();
  await pitchCard.locator('text=تجربتك').waitFor({ timeout: 10_000 });
  await page.waitForTimeout(300);
  const after = (await pitchCard.locator('div.flex.items-center.justify-center').first().innerText()).replace(/\s+/g, ' ');
  const lastTxt = (await pitchCard.locator('p.font-semibold').first().innerText()).replace(/\s+/g, ' ');
  log.push(`بعد التأكيد: ${after} · ${lastTxt}`);
  check(/زاد|نقص|ما اتغيرش/.test(lastTxt), 'بيقولك زاد ولا نقص بكام');
  check((await page.locator('button[aria-label^="بدّل "]').count()) === 15, 'الملعب لسه 15 بعد التبديلة');
  await pitchCard.evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -12));
  await shot('10-after');

  if (theme === 'dark') {
    const moves = await pitchCard.locator('ul li').count();
    log.push(`تبديلات التجربة: ${moves}، وكل واحدة جنبها تأثيرها`);

    // 5) البحث بالاسم
    await page.locator('button[aria-label^="بدّل "]').first().click();
    await sheet.locator('input').waitFor();
    await page.waitForTimeout(500);
    await sheet.locator('input').fill('a');
    await page.waitForTimeout(700);
    check(await sheet.locator('text=نتيجة البحث').isVisible(), 'البحث بالاسم شغال');
    await sheet.locator('button[aria-label="اقفل"]').click();

    // 6) التجربة منفصلة: مفيش تبديلات اتسجلت في المخطط ولا "عملتها في الرسمي"، وبتفضل بعد ما الصفحة تتفتح تاني
    const keys = await page.evaluate(() => Object.keys(localStorage));
    check(!keys.some((k) => k.startsWith('fpl.planner.')) && !keys.includes('fpl.recorded'), 'المخطط والتسجيل متلمسوش');
    check(keys.some((k) => k.startsWith('fpl.try.')), 'التجربة محفوظة على الموبايل لوحدها');
    const realAfter = await page.locator('section').first().locator('.text-4xl').innerText();
    check(realAfter === real, `التقييم الحقيقي فوق متغيرش (${realAfter})`);
    await page.reload();
    await pitchCard.locator('text=تجربتك').waitFor({ timeout: 120_000 });
    check(true, 'التجربة رجعت بعد إعادة فتح الصفحة');
    // 7) رجّع فريقي
    await pitchCard.locator('button', { hasText: 'رجّع فريقي' }).click();
    await page.waitForTimeout(500);
    check((await pitchCard.locator('text=تجربتك').count()) === 0, '"رجّع فريقي" رجّع كل حاجة');
    // 8) فريق تاني بالـ Team ID: من غير ملعب تجربة
    await page.goto(origin + '/rating?id=6359235');
    await page.waitForSelector('text=الخطوط', { timeout: 120_000 });
    check((await page.locator('text=جرّب على الملعب').count()) === 0, 'فريق تاني: من غير ملعب تجربة');
    // صورة شريط التبويبات
    await page.goto(origin + '/rating');
    await page.waitForSelector('button[aria-label^="بدّل "]', { timeout: 120_000 });
    await page.locator('nav').screenshot({ path: `${OUT}/12-tab-${theme}.png` });
  }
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
