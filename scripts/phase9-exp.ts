/**
 * المرحلة 9: تجارب على المساعد في المحاكي (3 مواسم، الجولات 6–38).
 *   npm run phase9-exp -- --set=hits      ← الـ -4: الجريء كاقتراح، والهامش، والـ beam، وقيمة التخزين
 * كل سطر: مجموع النقط الحقيقية في كل موسم، والمتوسط، وعدد الـ -4.
 */
import { playSeason, type ChipPolicy, type LpSolver, type SimOptions } from '../packages/core/src/index';
import { HOLDOUT_SEASON, TRAIN_SEASONS, attachMarket, loadSeason } from './history-data';

const set = process.argv.find((a) => a.startsWith('--set='))?.slice(6) ?? 'hits';
const chips = (process.argv.find((a) => a.startsWith('--chips='))?.slice(8) ?? 'none') as ChipPolicy;
const highs = (await import('highs')).default as unknown as () => Promise<LpSolver>;
const solver = await highs();
const seasonArg = process.argv.find((a) => a.startsWith('--season='))?.slice(9);
const seasons = seasonArg ? seasonArg.split(',') : [...TRAIN_SEASONS, HOLDOUT_SEASON];
const data = [];
for (const s of seasons) {
  const ds = await loadSeason(s);
  await attachMarket(ds, s);
  data.push({ s, ds });
}

type V = { key: string; o: SimOptions };
const FT_HALF = [0, 0.8, 0.6, 0.45, 0.3, 0.15];
const FT_HIGH = [0, 2.2, 1.6, 1.2, 0.8, 0.4];
const variants: Record<string, V[]> = {
  hits: [
    { key: 'المنشور (الجريء مش بيتقترح)', o: { plan: { recommendBold: false, hitMargin: 1.5 } } },
    { key: 'الجريء يتقترح، هامش 1.5', o: { plan: { recommendBold: true } } },
    { key: 'الجريء يتقترح، هامش 1', o: { plan: { recommendBold: true, hitMargin: 1 } } },
    { key: 'الجريء يتقترح، هامش 0.5', o: { plan: { recommendBold: true, hitMargin: 0.5 } } },
    { key: 'الجريء يتقترح، هامش 0', o: { plan: { recommendBold: true, hitMargin: 0 } } },
    { key: 'beam أعرض (14/70)', o: { beam: 14, candidates: 70, plan: { recommendBold: false, hitMargin: 1.5 } } },
    { key: 'beam أعرض + الجريء هامش 1.5', o: { beam: 14, candidates: 70, plan: { recommendBold: true } } },
    { key: 'قيمة التخزين نص', o: { plan: { recommendBold: false, hitMargin: 1.5, ftValues: FT_HALF } } },
    { key: 'قيمة التخزين أعلى', o: { plan: { recommendBold: false, hitMargin: 1.5, ftValues: FT_HIGH } } },
    { key: 'قيمة التخزين نص + الجريء هامش 1.5', o: { plan: { ftValues: FT_HALF, recommendBold: true } } },
  ],
  hitsChips: [
    { key: 'المنشور', o: { plan: { recommendBold: false, hitMargin: 1.5 } } },
    { key: 'الجريء هامش 0.75', o: { plan: { recommendBold: true, hitMargin: 0.75 } } },
  ],
  wcChips: [
    { key: 'الوايلد كارد × 0.5 (المنشور)', o: { plan: { recommendBold: true, hitMargin: 0.75 }, bbAfterWc: false } },
    { key: 'الوايلد كارد × 0.5 + البنش بوست بعده', o: { plan: { recommendBold: true, hitMargin: 0.75 }, bbAfterWc: true } },
    { key: 'الوايلد كارد × 1 + البنش بوست بعده', o: { plan: { recommendBold: true, hitMargin: 0.75 }, bbAfterWc: true, wcScale: 1 } },
    { key: 'الوايلد كارد × 2.4 + البنش بوست بعده', o: { plan: { recommendBold: true, hitMargin: 0.75 }, bbAfterWc: true, wcScale: 2.4 } },
  ],
  hitsSoon: [
    { key: 'الجريء هامش 0.75 + من غير -4 قبل وايلد/فري هيت بـ 3', o: { plan: { recommendBold: true, hitMargin: 0.75 }, noHitsBeforeChip: 3 } },
  ],
  hits2: [
    { key: 'المنشور', o: { plan: { recommendBold: false, hitMargin: 1.5 } } },
    { key: 'الجريء هامش 0.5', o: { plan: { recommendBold: true, hitMargin: 0.5 } } },
    { key: 'الجريء هامش 0.75', o: { plan: { recommendBold: true, hitMargin: 0.75 } } },
    { key: 'الجريء هامش 0.5 + beam أعرض (14/70)', o: { beam: 14, candidates: 70, plan: { recommendBold: true, hitMargin: 0.5 } } },
    { key: 'الجريء هامش 0.5 + قيمة التخزين نص', o: { plan: { recommendBold: true, hitMargin: 0.5, ftValues: FT_HALF } } },
    { key: 'الجريء هامش 0.5 + قيمة التخزين أعلى', o: { plan: { recommendBold: true, hitMargin: 0.5, ftValues: FT_HIGH } } },
    { key: 'beam أعرض بس', o: { beam: 14, candidates: 70, plan: { recommendBold: false, hitMargin: 1.5 } } },
  ],
};
const starts = Number(process.argv.find((a) => a.startsWith('--starts='))?.slice(9) ?? 0);
const seedArg = process.argv.find((a) => a.startsWith('--seeds='))?.slice(8);
const seeds = seedArg ? seedArg.split(',').map(Number) : starts ? Array.from({ length: starts }, (_, k) => 1000 + k) : [0];
const json = process.argv.includes('--json');
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',').map(Number);
const list = (variants[set] ?? []).filter((_, k) => !only || only.includes(k));
console.log(`> بدايات: ${starts || 'أحسن 15 بس'}، يعني ${seeds.length * seasons.length} موسم لكل تجربة. الأرقام = متوسط الموسم.`);
console.log(`| التجربة (${chips}) | ${seasons.join(' | ')} | المتوسط | الـ -4 (للموسم) | التبديلات (للموسم) |`);
console.log(`|---|${seasons.map(() => '---|').join('')}---|---|---|`);
const results: { key: string; per: number[][] }[] = [];
for (const v of list) {
  const tot: number[] = [];
  let hits = 0;
  let moves = 0;
  const per: number[][] = [];
  for (const { ds } of data) {
    const xs: number[] = [];
    for (const seed of seeds) {
      const r = playSeason(ds, { transfers: 'assistant', chips, solver, beam: 4, candidates: 30, startSeed: seed || undefined, ...v.o });
      xs.push(r.total);
      if (json) console.log(JSON.stringify({ v: v.key, s: data[per.length]!.s, seed, total: r.total, hits: r.hits, chips: r.chips.map((c) => `${c.chip}@${c.gw}`).join(' ') }));
      hits += r.hits;
      moves += r.transfers;
    }
    per.push(xs);
    tot.push(xs.reduce((a, b) => a + b, 0) / xs.length);
  }
  results.push({ key: v.key, per });
  const n = seeds.length * seasons.length;
  console.log(`| ${v.key} | ${tot.map((x) => x.toFixed(0)).join(' | ')} | ${(tot.reduce((a, b) => a + b, 0) / tot.length).toFixed(1)} | ${(hits / n).toFixed(1)} | ${(moves / n).toFixed(1)} |`);
}

// المقارنة الزوجية قدام أول تجربة (نفس البداية ونفس الموسم): كسب كام مرة، ومتوسط الفرق ± الخطأ
if (results.length > 1) {
  console.log('\n| التجربة قدام الأولى | متوسط الفرق | ± (خطأ المتوسط) | كسبت/خسرت/تعادل |');
  console.log('|---|---|---|---|');
  const a = results[0]!.per.flat();
  for (const r of results.slice(1)) {
    const b = r.per.flat();
    const d = b.map((x, k) => x - a[k]!);
    const m = d.reduce((x, y) => x + y, 0) / d.length;
    const se = Math.sqrt(d.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, d.length - 1) / d.length);
    console.log(`| ${r.key} | ${m >= 0 ? '+' : ''}${m.toFixed(1)} | ${se.toFixed(1)} | ${d.filter((x) => x > 0).length}/${d.filter((x) => x < 0).length}/${d.filter((x) => x === 0).length} |`);
  }
}

// ───── (ج) الوايلد كارد: المكسب الحقيقي قدام التقدير ─────
if (set === 'wc') {
  const gwsList = [7, 10, 13, 16, 19, 22, 25, 28, 31];
  const pts: { est: number; real: number; s: string; seed: number; gw: number }[] = [];
  for (const { s, ds } of data) {
    for (const seed of seeds) {
      const base = playSeason(ds, { transfers: 'assistant', chips: 'none', solver, beam: 4, candidates: 30, startSeed: seed || undefined });
      for (const g of gwsList) {
        const to = Math.min(38, g + 7);
        const f = playSeason(ds, { transfers: 'assistant', chips: 'none', solver, beam: 4, candidates: 30, startSeed: seed || undefined, to, forceChip: { chip: 'wildcard', gw: g } });
        const baseTo = base.gws.filter((x) => x.gw <= to).reduce((a, x) => a + x.points, 0);
        pts.push({ est: f.wcEstimate ?? 0, real: f.total - baseTo, s, seed, gw: g });
      }
      process.stdout.write('.');
    }
  }
  const n = pts.length;
  const mE = pts.reduce((a, p) => a + p.est, 0) / n;
  const mR = pts.reduce((a, p) => a + p.real, 0) / n;
  const cov = pts.reduce((a, p) => a + (p.est - mE) * (p.real - mR), 0);
  const vE = pts.reduce((a, p) => a + (p.est - mE) ** 2, 0);
  const vR = pts.reduce((a, p) => a + (p.real - mR) ** 2, 0);
  const slope0 = pts.reduce((a, p) => a + p.est * p.real, 0) / pts.reduce((a, p) => a + p.est * p.est, 0);
  console.log(`\n\n> الوايلد كارد: ${n} تجربة (${data.length} مواسم × ${seeds.length} بداية × ${gwsList.length} جولات)`);
  console.log(`| | القيمة |\n|---|---|`);
  console.log(`| متوسط التقدير (قبل الضرب) | ${mE.toFixed(1)} |`);
  console.log(`| متوسط المكسب الحقيقي (8 جولات) | ${mR.toFixed(1)} |`);
  console.log(`| الارتباط بين التقدير والحقيقي | ${(cov / Math.sqrt(vE * vR)).toFixed(2)} |`);
  console.log(`| الرقم اللي بيضرب التقدير عشان يقرّب للحقيقي (من الصفر) | ${slope0.toFixed(2)} |`);
  // الجولة اللي التقدير شايفها الأحسن (في كل موسم وبداية) قدام متوسط الجولات
  let chosen = 0;
  let avg = 0;
  let groups = 0;
  for (const { s } of data)
    for (const seed of seeds) {
      const g = pts.filter((p) => p.s === s && p.seed === seed);
      const half = g.filter((p) => p.gw <= 19);
      const best = half.reduce((a, b) => (b.est > a.est ? b : a));
      chosen += best.real;
      avg += half.reduce((a, b) => a + b.real, 0) / half.length;
      groups++;
    }
  console.log(`| النص الأول: المكسب الحقيقي في الجولة اللي التقدير اختارها | ${(chosen / groups).toFixed(1)} |`);
  console.log(`| النص الأول: متوسط المكسب الحقيقي في كل الجولات | ${(avg / groups).toFixed(1)} |`);
  console.log('\n| الجولة | التقدير | الحقيقي |\n|---|---|---|');
  for (const g of gwsList) {
    const xs = pts.filter((p) => p.gw === g);
    console.log(`| ${g} | ${(xs.reduce((a, p) => a + p.est, 0) / xs.length).toFixed(1)} | ${(xs.reduce((a, p) => a + p.real, 0) / xs.length).toFixed(1)} |`);
  }
}
