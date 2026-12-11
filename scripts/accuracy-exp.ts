/**
 * تجارب الدقة (D62، خطة التحسين: بند الدقة 1 و2).
 *   npm run accuracy-exp -- --part=leak      ← هل xP بتاع FPL في بيانات المواسم القديمة اتسجل قبل الجولة ولا بعدها؟
 *   npm run accuracy-exp -- --part=blend     ← دمج توقعنا مع xP بتاع FPL بأوزان مختلفة، بالقاعدة الذهبية
 *   npm run accuracy-exp -- --part=dump      ← يطلّع المواصفات لكل (لاعب × جولة) لتدريب الموديل المتعلم (scripts/ml/train.py)
 *   npm run accuracy-exp -- --part=ml        ← يقيس توقعات الموديل المتعلم (.cache/exp/ml-pred.json) بالقاعدة الذهبية
 *
 * الموسم الحالي: xP الحقيقي اللي السيرفر سجّله قبل كل ديدلاين (ep_next) من /api/dataset، ومحتاج EXP_TOKEN (توكن جهاز تجربة، مبيتسجلش).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { PARAMS, parseCsv, type ModelDataset, type Projection } from '../packages/core/src/index';
import { CURRENT_SEASON, HOLDOUT_SEASON, TRAIN_SEASONS, attachMarket, loadCurrent, loadSeason } from './history-data';
import { combine, golden, score, type Score } from './train-lib';

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const part = arg('part') ?? 'leak';
const EXP = new URL('../.cache/exp/', import.meta.url);
mkdirSync(EXP, { recursive: true });
const log = (...a: unknown[]) => console.log(...a);
const f3 = (x: number) => x.toFixed(3);
const f2 = (x: number) => x.toFixed(2);

/** xP والنقط لكل (جولة، لاعب) من merged_gw.csv (الدبل: مجموع الماتشين) */
function seasonXp(season: string): { xp: Map<string, number>; pts: Map<string, number> } {
  const rows = parseCsv(readFileSync(new URL(`../.cache/history/${season}/gws_merged_gw.csv`, import.meta.url), 'utf8'));
  const xp = new Map<string, number>();
  const pts = new Map<string, number>();
  for (const r of rows) {
    const k = `${r.GW ?? r.round}:${r.element}`;
    xp.set(k, (xp.get(k) ?? 0) + Number(r.xP));
    pts.set(k, (pts.get(k) ?? 0) + Number(r.total_points));
  }
  return { xp, pts };
}

/** xP اللي السيرفر سجّله قبل كل ديدلاين في الموسم الحالي */
async function currentEp(): Promise<Map<string, number>> {
  const file = new URL('dataset-current.json', EXP);
  if (!existsSync(file)) {
    const token = process.env.EXP_TOKEN;
    if (!token) throw new Error('محتاج EXP_TOKEN لأول مرة');
    const r = await fetch('https://fpl.flashoneg.com/api/dataset', { headers: { authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    writeFileSync(file, await r.text());
  }
  const d = JSON.parse(readFileSync(file, 'utf8')) as { ep: Record<string, Record<string, number>> };
  const m = new Map<string, number>();
  for (const [g, rows] of Object.entries(d.ep ?? {})) for (const [id, v] of Object.entries(rows)) m.set(`${g}:${id}`, v);
  return m;
}

function corr(a: number[], b: number[]): number {
  const n = a.length;
  const ma = a.reduce((x, y) => x + y, 0) / n;
  const mb = b.reduce((x, y) => x + y, 0) / n;
  let s = 0, sa = 0, sb = 0;
  for (let i = 0; i < n; i++) {
    s += (a[i]! - ma) * (b[i]! - mb);
    sa += (a[i]! - ma) ** 2;
    sb += (b[i]! - mb) ** 2;
  }
  return s / Math.sqrt(sa * sb);
}

async function loadAll() {
  const train = await Promise.all(TRAIN_SEASONS.map(async (s) => ({ name: s, ds: await loadSeason(s) })));
  const holdout = { name: HOLDOUT_SEASON, ds: await loadSeason(HOLDOUT_SEASON) };
  const current = loadCurrent();
  for (const t of train) await attachMarket(t.ds, t.name);
  await attachMarket(holdout.ds, holdout.name);
  await attachMarket(current, CURRENT_SEASON);
  return { train, holdout, current };
}

type Adj = (season: string) => ((t: number, pr: Projection) => number | undefined) | undefined;
function evalWith(d: Awaited<ReturnType<typeof loadAll>>, adj: Adj): { train: Score; holdout: Score; current: Score } {
  return {
    train: combine(d.train.map((t) => score(t.ds, 6, 38, PARAMS, { adjust: adj(t.name) }))),
    holdout: score(d.holdout.ds, 6, 38, PARAMS, { adjust: adj(d.holdout.name) }),
    current: score(d.current, 6, 14, PARAMS, { adjust: adj(CURRENT_SEASON) }),
  };
}
const row = (name: string, s: Score) => `| ${name} | ${s.n} | ${f3(s.mae)} | ${f3(s.rank)} | ${f2(s.top20)} | ${f2(s.cap)} |`;
function report(title: string, base: ReturnType<typeof evalWith>, ev: ReturnType<typeof evalWith>) {
  log(`\n### ${title}`);
  log('| | العدد | الغلط | الترتيب | أحسن 20 | الكابتن |\n|---|---|---|---|---|---|');
  for (const k of ['train', 'holdout', 'current'] as const) {
    log(row(`${k} قبل`, base[k]));
    log(row(`${k} بعد`, ev[k]));
  }
  const why: string[] = [];
  for (const k of ['train', 'holdout', 'current'] as const) {
    const g = golden(ev[k], base[k]);
    if (!g.ok) why.push(`${k}: ${g.why.join('، ')}`);
  }
  log(why.length ? `❌ ما عدّاش: ${why.join(' · ')}` : '✅ عدّى القاعدة الذهبية على التلات مجموعات');
}

if (part === 'leak') {
  // لو xP(t) اتسجل قبل الجولة t، يبقى مبني على الفورم لحد t-1، ومش هيبقى قريب أوي من نقط t نفسها
  for (const s of [...TRAIN_SEASONS, HOLDOUT_SEASON]) {
    const { xp, pts } = seasonXp(s);
    const a: number[] = [], prev: number[] = [], incl: number[] = [], act: number[] = [], next: number[] = [];
    const ids = new Set([...xp.keys()].map((k) => k.split(':')[1]!));
    for (let t = 6; t <= 37; t++)
      for (const id of ids) {
        const k = `${t}:${id}`;
        if (!xp.has(k)) continue;
        const p = (g: number) => pts.get(`${g}:${id}`);
        const mean = (gs: number[]) => {
          const v = gs.map(p).filter((x): x is number => x !== undefined);
          return v.length ? v.reduce((x, y) => x + y, 0) / v.length : 0;
        };
        a.push(xp.get(k)!);
        prev.push(mean([t - 4, t - 3, t - 2, t - 1]));
        incl.push(mean([t - 3, t - 2, t - 1, t]));
        act.push(p(t) ?? 0);
        next.push(p(t + 1) ?? 0);
      }
    log(
      `${s}: n=${a.length} · xP(t) مع فورم لحد t-1: ${f3(corr(a, prev))} · مع فورم لحد t: ${f3(corr(a, incl))} · مع نقط t: ${f3(corr(a, act))} · مع نقط t+1: ${f3(corr(a, next))}`,
    );
  }
}

if (part === 'blend') {
  const d = await loadAll();
  const xps = new Map<string, Map<string, number>>();
  for (const s of [...TRAIN_SEASONS, HOLDOUT_SEASON]) xps.set(s, seasonXp(s).xp);
  xps.set(CURRENT_SEASON, await currentEp());
  // shift: 0 = xP(t) للجولة t (لو اتسجل قبلها)، 1 = xP(t-1) (لو اتسجل بعد الجولة t-1، يبقى توقع t)
  const shift = Number(arg('shift') ?? 0);
  const base = evalWith(d, () => undefined);
  const covered = (s: string) => {
    const m = xps.get(s)!;
    return [...m.keys()].filter((k) => Number(k.split(':')[0]) >= 6).length;
  };
  log(`xP متاح: ${[...xps.keys()].map((s) => `${s} ${covered(s)}`).join('، ')}`);
  for (const w of (arg('w') ?? '0.8,0.6,0.5').split(',').map(Number)) {
    const adj: Adj = (s) => {
      const m = xps.get(s)!;
      const sh = s === CURRENT_SEASON ? 0 : shift;
      return (t, pr) => {
        const x = m.get(`${t - sh}:${pr.id}`);
        return x === undefined ? undefined : w * pr.xp[0]! + (1 - w) * x;
      };
    };
    report(`دمج: ${w} توقعنا + ${f2(1 - w)} xP (shift=${shift})`, base, evalWith(d, adj));
  }
}

if (part === 'dump') {
  // المواصفات لكل (لاعب × جولة) من اللي قبل الجولة بس (الـ backtest بيضيف الجولة t بعد ما يتوقعها)
  const d = await loadAll();
  const sets: [string, ModelDataset, number][] = [...d.train.map((t) => [t.name, t.ds, 38] as [string, ModelDataset, number]), [d.holdout.name, d.holdout.ds, 38], [CURRENT_SEASON, d.current, 14]];
  const out: (string | number)[][] = [];
  const header = ['season', 't', 'id', 'pos', 'ours', 'pts', 'min', 'nfx', 'home', 'fOpp', 'fSt', 'fApp', 'fM60', 'fMin', 'sMin', 'sSt', 'sXg', 'sXa', 'sSv', 'sDch', 'sBn', 'sBps', 'sOpp', 'last1', 'last4', 'ppg', 'seasonGws', 'pPlay', 'p60', 'mins', 'xg', 'xa', 'pCS', 'lamAg', 'saves', 'dc', 'bonus'];
  for (const [name, ds] of sets) {
    score(ds, 6, name === CURRENT_SEASON ? 14 : 38, PARAMS, {
      squads: 0,
      inspect: (t, pr, actual, st) => {
        const f = st.players[pr.id];
        if (!f) return;
        const n = pr.next;
        const sum = (k: 'pPlay' | 'p60' | 'mins' | 'xg' | 'xa' | 'pCS' | 'lamAgainst' | 'saves' | 'dcProb' | 'bonus') => n.reduce((a, x) => a + x[k], 0);
        const last = f.last.slice(-4);
        out.push([
          name, t, pr.id, ['GKP', 'DEF', 'MID', 'FWD'].indexOf(pr.pos) + 1, pr.xp[0]!, actual?.pts ?? 0, actual?.min ?? 0, n.length,
          n.filter((x) => x.home).length, f.fOpp, f.fSt, f.fApp, f.fM60, f.fMin, f.sMin, f.sSt, f.sXg, f.sXa, f.sSv, f.sDch, f.sBn, f.sBps, f.sOpp,
          f.last.at(-1) ?? 0, last.length ? last.reduce((a, b) => a + b, 0) / last.length : 0, f.seasonGws ? f.seasonPts / f.seasonGws : 0, f.seasonGws,
          sum('pPlay'), sum('p60'), sum('mins'), sum('xg'), sum('xa'), sum('pCS'), sum('lamAgainst'), sum('saves'), sum('dcProb'), sum('bonus'),
        ]);
      },
    });
    log(`${name}: ${out.filter((r) => r[0] === name).length} صف`);
  }
  writeFileSync(new URL('features.csv', EXP), [header.join(','), ...out.map((r) => r.join(','))].join('\n'));
  log('اتكتب .cache/exp/features.csv');
}

if (part === 'ml') {
  const d = await loadAll();
  const preds = JSON.parse(readFileSync(new URL(arg('file') ?? 'ml-pred.json', EXP), 'utf8')) as Record<string, number>;
  const base = evalWith(d, () => undefined);
  const w = Number(arg('w') ?? 0);
  const adj: Adj = (s) => (t, pr) => {
    const x = preds[`${s}:${t}:${pr.id}`];
    return x === undefined ? undefined : w * pr.xp[0]! + (1 - w) * x;
  };
  report(`الموديل المتعلم${w ? ` (${w} توقعنا + ${f2(1 - w)} المتعلم)` : ''}`, base, evalWith(d, adj));
}
