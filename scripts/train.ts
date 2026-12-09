/**
 * التدريب (المرحلة 7): أمر واحد بيعيد كل حاجة.
 *   npm run train                 ← يدرب ويقيس، ويدخّل بس اللي عدّى القاعدة الذهبية على التدريب و2025/26 والموسم الحالي
 *   npm run train -- --adopt=minutes,pens   ← يدخّل حاجات بقرار صريح من صاحب المشروع حتى لو فشلت بفرق صغير (بيتكتب في الملف)
 *
 * الناتج:
 *   packages/core/src/model/trained/params.json  (الأرقام الجاهزة اللي السيرفر والموبايل بيستخدموها)
 *   docs/model-report.md                          (الجداول قبل وبعد لكل جزء)
 */
import { writeFileSync } from 'node:fs';
import { backtest, POSITION_BY_TYPE, scoringPts, simulate, withParams, type ModelParams } from '../packages/core/src/index';
import { CURRENT_SEASON, HISTORY_SOURCE, HOLDOUT_SEASON, ODDS_SOURCE, TRAIN_SEASONS, attachMarket, loadCurrent, loadSeason } from './history-data';
import {
  collectBonus, collectMinutes, combine, coordinateSearch, evaluate, fitLinear, fitLogistic, golden, objective, score, table, type Data, type Eval,
} from './train-lib';

const adoptArg = process.argv.find((a) => a.startsWith('--adopt='))?.slice('--adopt='.length).split(',').filter(Boolean) ?? [];

/** نقطة البداية: الموديل زي ما كان قبل المرحلة 7 */
const BASE: ModelParams = {
  version: 'phase2',
  trainedAt: null,
  seasons: [],
  fit: { halfLife: 10, xgWeight: 0.7, priorWeight: 4 },
  hl: { fast: 3, slow: 10 },
  shrink: { xMin: 450, svMin: 360, dcStarts: 4, cardMin: 900, bnMin: 600 },
  minutes: null,
  bonus: null,
  pens: null,
  market: null,
  range: null,
};

const log = (...a: unknown[]) => console.log(...a);
const r3 = (x: number) => Math.round(x * 1000) / 1000;

log(`📥 البيانات: ${HISTORY_SOURCE} (رخصة MIT) — تدريب ${TRAIN_SEASONS.join(' و')}، واختبار ${HOLDOUT_SEASON} كامل والموسم الحالي (6–14)`);
const d: Data = {
  train: await Promise.all(TRAIN_SEASONS.map(async (s) => ({ name: s, ds: await loadSeason(s) }))),
  holdout: { name: HOLDOUT_SEASON, ds: await loadSeason(HOLDOUT_SEASON) },
  current: loadCurrent(),
};
// أسعار المراهنات بتتربط بكل ماتش من الأول، بس مش بتأثر غير لما وزن السوق > 0
const mk = [
  ...(await Promise.all(d.train.map((t) => attachMarket(t.ds, t.name)))),
  await attachMarket(d.holdout.ds, d.holdout.name),
  await attachMarket(d.current, CURRENT_SEASON),
];
log(`💹 أسعار المراهنات: ${ODDS_SOURCE} — اتربط ${mk.map((m) => `${m.matched}/${m.total}`).join('، ')} ماتش`);
const report: string[] = [
  '# تقرير التدريب (اتولّد من `npm run train`)',
  '',
  `> ${new Date().toISOString().slice(0, 10)}. التدريب على ${TRAIN_SEASONS.join(' و')}، والاختبار على ${HOLDOUT_SEASON} كامل (موسم الموديل ما شافوش) والموسم الحالي (الجولات 6–14).`,
  '> كل جولة اتوقعت من الجولات اللي قبلها بس. "الكابتن" = متوسط النقط الحقيقية للاعب اللي الموديل بيختاره كابتن من 100 فريق عشوائي واقعي (15 لاعب بالملكية) كل جولة.',
  '> القاعدة الذهبية: التعديل يدخل بس لو الترتيب وأحسن 20 والكابتن اتحسنوا، والغلط مزادش أكتر من 0.01، على التلات مجموعات.',
];
const before = evaluate(d, BASE);
report.push(table('خط الأساس (الموديل قبل المرحلة 7)', before, before).split('\n').filter((l, i) => i < 4 || l.includes('قبل')).join('\n'));

type Verdict = { name: string; ar: string; params: ModelParams; ev: Eval; pass: boolean; why: string[] };
const verdicts: Verdict[] = [];
function judge(name: string, ar: string, params: ModelParams): Verdict {
  const ev = evaluate(d, params);
  const why: string[] = [];
  for (const k of ['train', 'holdout', 'current'] as const) {
    const g = golden(ev[k], before[k]);
    if (!g.ok) why.push(`${k === 'train' ? 'التدريب' : k === 'holdout' ? HOLDOUT_SEASON : 'الموسم الحالي'}: ${g.why.join('، ')}`);
  }
  const v = { name, ar, params, ev, pass: why.length === 0, why };
  verdicts.push(v);
  report.push(table(`${ar} ${v.pass ? '✅ عدّى' : '❌ ما عدّاش'}`, before, ev));
  if (!v.pass) report.push('', `**ليه:** ${why.join(' · ')}`);
  log(`${v.pass ? '✅' : '❌'} ${ar}${v.pass ? '' : ` — ${why.join(' · ')}`}`);
  return v;
}

// ز) ضبط الإعدادات الموجودة (البحث على التدريب بس، وأي حاجة بتنزّل أحسن 20 أو الكابتن بتترفض جوه البحث)
log('🔧 ز) ضبط الإعدادات...');
const set = <K extends 'fit' | 'hl' | 'shrink'>(k: K, f: string) => ({
  get: (p: ModelParams) => (p[k] as Record<string, number>)[f]!,
  set: (p: ModelParams, v: number) => withParams({ [k]: { ...(p[k] as object), [f]: v } } as Partial<ModelParams>, p),
});
const tuned = coordinateSearch(d, BASE, [
  { name: 'fit.halfLife', values: [5, 7, 10, 15, 25], ...set('fit', 'halfLife') },
  { name: 'fit.xgWeight', values: [0.5, 0.6, 0.7, 0.8, 0.9, 1], ...set('fit', 'xgWeight') },
  { name: 'fit.priorWeight', values: [1, 2, 4, 8, 16], ...set('fit', 'priorWeight') },
  { name: 'hl.fast', values: [1.5, 2, 3, 4, 6], ...set('hl', 'fast') },
  { name: 'hl.slow', values: [5, 7, 10, 15, 25], ...set('hl', 'slow') },
  { name: 'shrink.xMin', values: [200, 300, 450, 700, 1000], ...set('shrink', 'xMin') },
  { name: 'shrink.bnMin', values: [300, 600, 1000, 1500], ...set('shrink', 'bnMin') },
  { name: 'shrink.svMin', values: [180, 360, 720], ...set('shrink', 'svMin') },
  { name: 'shrink.dcStarts', values: [2, 4, 8], ...set('shrink', 'dcStarts') },
], 2, () => {});
report.push('', `**القيم اللي البحث اختارها:** fit ${JSON.stringify(tuned.fit)} · hl ${JSON.stringify(tuned.hl)} · shrink ${JSON.stringify(tuned.shrink)}`);
const vTune = judge('tune', 'ز) ضبط الإعدادات', tuned);

// د) الدقايق: logistic لاحتمال البداية من المواسم اللي فاتت (بيقدر ينزّل الاحتمال بس، مش يعلّيه فوق الحسبة القديمة)
log('⏱️ د) الدقايق...');
const mins = d.train.map((t) => collectMinutes(t.ds, BASE.hl));
const mask = [0, 1, 2, 3, 4, 5];
const wSub = fitLogistic(mins.flatMap((m) => m.X).map((x) => mask.map((i) => x[i]!)), mins.flatMap((m) => m.y), 1);
const startW = new Array<number>(9).fill(0);
mask.forEach((i, k) => (startW[i] = r3(wSub[k]!)));
const minutesP = { start: startW, m60: [0.2, 0.6] as [number, number], sub: [0.2, 0.8] as [number, number], blend: 1, up: 0 };
report.push('', `**موديل البداية:** ${mins.reduce((a, m) => a + m.y.length, 0)} صف تدريب. المعاملات: ${startW.slice(0, 6).join('، ')}`);
const vMin = judge('minutes', 'د) الدقايق المتعلمة', withParams({ minutes: minutesP }, BASE));

// و) البونص من الـ BPS
log('⭐ و) البونص...');
const bon = d.train.map((t) => collectBonus(t.ds, 6, 38, BASE));
const bonusCoef = fitLinear(bon.flatMap((b) => b.X), bon.flatMap((b) => b.y)).map(r3);
const vBonus = judge('bonus', 'و) البونص من الـ BPS', withParams({ bonus: { coef: bonusCoef } }, BASE));

// هـ) البلنتيات: المسدد الأول
log('🎯 هـ) البلنتيات...');
const pensP = { xgPerPen: 0.76, perMatch: 0.13, weight: 1 };
const vPens = judge('pens', 'هـ) مسدد البلنتيات الأول', withParams({ pens: pensP }, BASE));

// المجموعة: الدقايق والبلنتيات مع بعض
const vCombo = judge('minutes+pens', 'د + هـ مع بعض', withParams({ minutes: minutesP, pens: pensP }, BASE));

// ح) المدى: النسب اللي بتخلي التغطية حوالي 80% على التدريب، وبنقيسها على 2025/26
log('📏 ح) المدى...');
const pts = scoringPts(null);
function coverage(ds: Data['current'], to: number, q: { lo: number; hi: number }): number {
  const pos = new Map(ds.players.map((p) => [p.id, POSITION_BY_TYPE[p.type]!]));
  let n = 0;
  let inside = 0;
  backtest(ds, 6, to, {}, {
    squads: 0,
    params: BASE,
    inspect: (_t, pr, a) => {
      const s = simulate(pr.next, pos.get(pr.id)!, pts, 400, pr.id, 10, q);
      const y = a?.pts ?? 0;
      n++;
      if (y >= s.lo && y <= s.hi) inside++;
    },
  });
  return inside / n;
}
const qs = [{ lo: 0.1, hi: 0.9 }, { lo: 0.15, hi: 0.85 }, { lo: 0.2, hi: 0.8 }, { lo: 0.2, hi: 0.85 }, { lo: 0.25, hi: 0.85 }, { lo: 0.25, hi: 0.9 }];
let bestQ = qs[0]!;
let bestCov = 0;
const covRows: string[] = ['| المدى (نسب الـ Monte Carlo) | التدريب | ' + HOLDOUT_SEASON + ' | الحالي |', '|---|---|---|---|'];
for (const q of qs) {
  const tr = d.train.map((t) => coverage(t.ds, 38, q));
  const c = tr.reduce((a, b) => a + b, 0) / tr.length;
  const h = coverage(d.holdout.ds, 38, q);
  const cu = coverage(d.current, 14, q);
  covRows.push(`| ${q.lo * 100}–${q.hi * 100} | ${(c * 100).toFixed(1)}% | ${(h * 100).toFixed(1)}% | ${(cu * 100).toFixed(1)}% |`);
  if (Math.abs(c - 0.8) < Math.abs(bestCov - 0.8)) {
    bestCov = c;
    bestQ = q;
  }
}
const holdCov = coverage(d.holdout.ds, 38, bestQ);
report.push('', '### ح) المدى بدل رقم واحد', '', 'النسبة المئوية للمرات اللي النقط الحقيقية وقعت فيها جوه المدى:', '', ...covRows, '',
  `**المختار:** ${bestQ.lo * 100}–${bestQ.hi * 100} (التدريب ${(bestCov * 100).toFixed(1)}%، و${HOLDOUT_SEASON} ${(holdCov * 100).toFixed(1)}%). المدى بيغير العرض بس، مش التوقع.`);

// القرار
const adopted = verdicts.filter((v) => v.pass || adoptArg.includes(v.name));
const pick = (k: 'minutes' | 'pens' | 'bonus') => {
  for (const v of [...adopted].reverse()) if (v.params[k]) return v.params[k];
  return null;
};
const final: ModelParams = {
  ...BASE,
  ...(adopted.some((v) => v.name === 'tune') ? { fit: tuned.fit, hl: tuned.hl, shrink: tuned.shrink } : {}),
  version: `phase7-${new Date().toISOString().slice(0, 10)}`,
  trainedAt: new Date().toISOString(),
  seasons: [...TRAIN_SEASONS],
  minutes: pick('minutes') as ModelParams['minutes'],
  pens: pick('pens') as ModelParams['pens'],
  bonus: pick('bonus') as ModelParams['bonus'],
  range: { ...bestQ, coverage: r3(holdCov) },
};
// ج) أسعار المراهنات: مقارنة بالموديل اللي دخل فوق (مش بخط الأساس)، والوزن بيتختار على التدريب بس
log('💹 ج) أسعار المراهنات...');
const curEv = evaluate(d, final);
const trainScore = (p: ModelParams) => combine(d.train.map((t) => score(t.ds, 6, 38, p)));
// وزنين: واحد للهجوم (أهداف الفريق) وواحد للدفاع (الأهداف المتقبلة والكلين شيت)
const wRows: string[] = ['| وزن السوق (هجوم / دفاع) | الغلط | الترتيب | أحسن 20 | الكابتن |', '|---|---|---|---|---|'];
let bestM = { weight: 0.5, def: 0.5 };
let bestObj = -Infinity;
for (const att of [0, 0.5, 1])
  for (const def of [0, 0.5, 1]) {
    if (att === 0 && def === 0) continue;
    const s = trainScore(withParams({ market: { weight: att, def } }, final));
    wRows.push(`| ${att} / ${def} | ${s.mae.toFixed(3)} | ${s.rank.toFixed(3)} | ${s.top20.toFixed(2)} | ${s.cap.toFixed(2)} |`);
    const o = objective(s, curEv.train);
    if (o > bestObj) {
      bestObj = o;
      bestM = { weight: att, def };
    }
  }
const bestW = `${bestM.weight} / ${bestM.def}`;
const marketP = withParams({ market: bestM }, final);
const mEv = evaluate(d, marketP);
const mWhy: string[] = [];
for (const k of ['train', 'holdout', 'current'] as const) {
  const g = golden(mEv[k], curEv[k]);
  if (!g.ok) mWhy.push(`${k === 'train' ? 'التدريب' : k === 'holdout' ? HOLDOUT_SEASON : 'الموسم الحالي'}: ${g.why.join('، ')}`);
}
const mPass = mWhy.length === 0;
report.push('', '### ج) أسعار المراهنات (football-data.co.uk)', '',
  `الأسعار قبل الماتش (متوسط السوق) ← احتمالات من غير هامش ← أهداف متوقعة (Poisson) ← دمج مع موديلنا. اتربط ${mk.map((m) => `${m.matched}/${m.total}`).join('، ')} ماتش.`,
  '', '**البحث عن الوزن على التدريب بس:**', '', ...wRows);
report.push(table(`ج) السوق بوزن (هجوم / دفاع) ${bestW} (قدام الموديل اللي دخل فوق) ${mPass ? '✅ عدّى' : '❌ ما عدّاش'}`, curEv, mEv));
if (!mPass) report.push('', `**ليه:** ${mWhy.join(' · ')}`);
log(`${mPass ? '✅' : '❌'} ج) السوق بوزن ${bestW}${mPass ? '' : ` — ${mWhy.join(' · ')}`}`);
if (mPass || adoptArg.includes('market')) {
  final.market = bestM;
  adopted.push({ name: 'market', ar: `ج) أسعار المراهنات (وزن ${bestW})`, params: marketP, ev: mEv, pass: mPass, why: mWhy });
}

const forced = adopted.filter((v) => !v.pass).map((v) => v.name);
const out = { ...final, adopted: adopted.map((v) => v.name), forcedByOwner: forced };
writeFileSync(new URL('../packages/core/src/model/trained/params.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
const finalEv = evaluate(d, final);
report.push(table('النتيجة النهائية (اللي دخل الملف)', before, finalEv));
report.push('', `**اللي دخل:** ${adopted.map((v) => v.ar).join('، ') || 'مفيش تعديل على التوقع'} + المدى.`);
if (forced.length) report.push('', `**دخل بقرار صريح من صاحب المشروع (\`--adopt\`) رغم إنه ما عدّاش القاعدة بالكامل:** ${forced.join('، ')}`);
writeFileSync(new URL('../docs/model-report.md', import.meta.url), report.join('\n') + '\n');
log(`\n📦 params.json: ${out.adopted.join(', ') || '(range only)'}${forced.length ? ` (forced: ${forced.join(', ')})` : ''}`);
void vTune, vMin, vBonus, vPens, vCombo;
