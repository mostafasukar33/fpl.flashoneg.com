/**
 * أدوات التدريب: تقييم أي إعدادات على المواسم (بالقاعدة الذهبية)، وبحث بسيط عن أحسن قيم.
 */
import {
  addGameweek, backtest, bonusX, emptyFeatures, logistic, minutesX, POSITION_BY_TYPE, teamAt, type BacktestOptions, type ModelDataset, type ModelParams,
} from '../packages/core/src/index';

export interface Score {
  n: number;
  gws: number;
  mae: number;
  rank: number;
  top20: number;
  cap: number;
  bias: number;
}

export interface Eval {
  train: Score;
  holdout: Score;
  current: Score;
}

export interface Data {
  train: { name: string; ds: ModelDataset }[];
  holdout: { name: string; ds: ModelDataset };
  current: ModelDataset;
}

/** فرق أحسن 20 والكابتن جولة بجولة بين إعدادين، ومعاه الخطأ المعياري (عشان نعرف الفرق حقيقي ولا حظ) */
export function paired(ds: ModelDataset, from: number, to: number, a: ModelParams, b: ModelParams) {
  const ra = backtest(ds, from, to, {}, { params: a, squads: 0 });
  const rb = backtest(ds, from, to, {}, { params: b, squads: 0 });
  const d = ra.perGw.map((g, i) => rb.perGw[i]!.model.top20 - g.model.top20);
  const m = d.reduce((x, y) => x + y, 0) / d.length;
  const sd = Math.sqrt(d.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, d.length - 1));
  return { top20Diff: m, se: sd / Math.sqrt(d.length) };
}

export function score(ds: ModelDataset, from: number, to: number, params: ModelParams, extra: Partial<BacktestOptions> = {}): Score {
  const r = backtest(ds, from, to, {}, { params, ...extra });
  const m = r.overall.model;
  return { n: m.n, gws: r.captain.model.gws, mae: m.mae, rank: m.spearman, top20: r.top20PerGw.model, cap: r.captain.model.squad, bias: m.bias };
}

/** متوسط موزون (بعدد التوقعات للغلط والترتيب، وبعدد الجولات لأحسن 20 والكابتن) */
export function combine(xs: Score[]): Score {
  const n = xs.reduce((a, x) => a + x.n, 0);
  const g = xs.reduce((a, x) => a + x.gws, 0);
  const wn = (k: 'mae' | 'rank' | 'bias') => xs.reduce((a, x) => a + x[k] * x.n, 0) / n;
  const wg = (k: 'top20' | 'cap') => xs.reduce((a, x) => a + x[k] * x.gws, 0) / g;
  return { n, gws: g, mae: wn('mae'), rank: wn('rank'), top20: wg('top20'), cap: wg('cap'), bias: wn('bias') };
}

export function evaluate(d: Data, params: ModelParams, extra: Partial<BacktestOptions> = {}): Eval {
  return {
    train: combine(d.train.map((t) => score(t.ds, 6, 38, params, extra))),
    holdout: score(d.holdout.ds, 6, 38, params, extra),
    current: score(d.current, 6, 14, params, extra),
  };
}

/**
 * رقم واحد للبحث على مواسم التدريب: الترتيب وأحسن 20 والكابتن.
 * أي حاجة بتنزّل أحسن 20 أو الكابتن أو بتزوّد الغلط عن نقطة البداية بتترفض (القاعدة الذهبية جوه البحث نفسه).
 */
export function objective(s: Score, base: Score): number {
  if (s.top20 < base.top20 || s.cap < base.cap || s.mae > base.mae + 0.01) return -Infinity;
  return 10 * (s.rank - base.rank) + (s.top20 - base.top20) + (s.cap - base.cap);
}

/** القاعدة الذهبية: الترتيب وأحسن 20 والكابتن يتحسنوا، والغلط ميبوظش (هامش 0.01) */
export function golden(after: Score, before: Score): { ok: boolean; why: string[] } {
  const why: string[] = [];
  if (!(after.rank > before.rank)) why.push(`الترتيب ${before.rank.toFixed(3)} ← ${after.rank.toFixed(3)}`);
  if (!(after.top20 > before.top20)) why.push(`أحسن 20 ${before.top20.toFixed(2)} ← ${after.top20.toFixed(2)}`);
  if (!(after.cap > before.cap)) why.push(`الكابتن ${before.cap.toFixed(2)} ← ${after.cap.toFixed(2)}`);
  if (after.mae > before.mae + 0.01) why.push(`الغلط ${before.mae.toFixed(3)} ← ${after.mae.toFixed(3)}`);
  return { ok: why.length === 0, why };
}

const f2 = (x: number) => x.toFixed(2);
const f3 = (x: number) => x.toFixed(3);
export function row(name: string, s: Score): string {
  return `| ${name} | ${s.gws} جولة / ${s.n} توقع | ${f3(s.mae)} | ${f3(s.rank)} | ${f2(s.top20)} | ${f2(s.cap)} | ${f2(s.bias)} |`;
}
export function table(title: string, before: Eval, after: Eval): string {
  const h = `\n### ${title}\n| | العدد | الغلط | الترتيب | أحسن 20 | الكابتن | الانحياز |\n|---|---|---|---|---|---|---|`;
  const lines = (['train', 'holdout', 'current'] as const).flatMap((k) => [row(`${k} قبل`, before[k]), row(`${k} بعد`, after[k])]);
  return [h, ...lines].join('\n');
}

/**
 * بحث بالإحداثيات: لكل إعداد نجرب قيمه وناخد الأحسن على التدريب بس، ونلف كذا مرة.
 * get/set بيقروا ويكتبوا الإعداد في نسخة من الإعدادات.
 */
export function coordinateSearch(
  d: Data,
  start: ModelParams,
  knobs: { name: string; values: number[]; get: (p: ModelParams) => number; set: (p: ModelParams, v: number) => ModelParams }[],
  rounds = 2,
  log = console.log,
): ModelParams {
  const base = combine(d.train.map((t) => score(t.ds, 6, 38, start)));
  let best = start;
  let bestObj = objective(base, base);
  for (let r = 0; r < rounds; r++) {
    let changed = false;
    for (const k of knobs) {
      const cur = k.get(best);
      for (const v of k.values) {
        if (v === cur) continue;
        const cand = k.set(best, v);
        const s = combine(d.train.map((t) => score(t.ds, 6, 38, cand)));
        const o = objective(s, base);
        if (o > bestObj + 1e-6) {
          bestObj = o;
          best = cand;
          changed = true;
          log(`  ${k.name}=${v}: obj ${o.toFixed(3)} (mae ${s.mae.toFixed(3)} rank ${s.rank.toFixed(3)} top20 ${s.top20.toFixed(2)} cap ${s.cap.toFixed(2)})`);
        }
      }
    }
    if (!changed) break;
  }
  return best;
}

/** صفوف تدريب موديل البداية: لكل لاعب في كل جولة فريقه لعب فيها، مدخلاته قبل الجولة، والنتيجة (بدأ ولا لأ) */
export function collectMinutes(ds: ModelDataset, hl: { fast: number; slow: number }): { X: number[][]; y: number[] } {
  const X: number[][] = [];
  const y: number[] = [];
  const st = emptyFeatures(hl);
  const playerTeam = new Map(ds.players.map((p) => [p.id, p.team]));
  const fxc = (g: number) => {
    const m = new Map<number, number>();
    for (const f of ds.fixtures) if (f.event === g) for (const t of [f.home, f.away]) m.set(t, (m.get(t) ?? 0) + 1);
    return m;
  };
  for (let t = 1; t <= 38; t++) {
    const fx = fxc(t);
    if (t >= 4) {
      const rows = new Map((ds.gws[t] ?? []).map((r) => [r.id, r]));
      for (const p of Object.values(st.players)) {
        if (p.fOpp < 0.3) continue;
        const team = teamAt(ds, p.id, t, playerTeam.get(p.id) ?? 0);
        const n = fx.get(team) ?? 0;
        if (!n) continue;
        // لاعب مشي من الدوري: مفيش صفوف بعد كده خالص، فمش بنحسبه
        if (!ds.teamByGw?.[t]?.[p.id] && !rows.has(p.id)) continue;
        X.push(minutesX(p));
        y.push(Math.min(1, (rows.get(p.id)?.st ?? 0) / n));
      }
    }
    addGameweek(st, t, ds.gws[t] ?? [], fx, playerTeam);
  }
  return { X, y };
}

/** logistic regression بنيوتن (IRLS) مع L2 صغير */
export function fitLogistic(X: number[][], y: number[], l2 = 1): number[] {
  const k = X[0]!.length;
  let w = new Array<number>(k).fill(0);
  for (let it = 0; it < 30; it++) {
    const g = new Array<number>(k).fill(0);
    const H = Array.from({ length: k }, () => new Array<number>(k).fill(0));
    for (let i = 0; i < X.length; i++) {
      const x = X[i]!;
      const p = logistic(w, x);
      const r = y[i]! - p;
      const v = p * (1 - p);
      for (let a = 0; a < k; a++) {
        g[a] += r * x[a]!;
        for (let b2 = 0; b2 < k; b2++) H[a]![b2] += v * x[a]! * x[b2]!;
      }
    }
    for (let a = 1; a < k; a++) {
      g[a] -= l2 * w[a]!;
      H[a]![a] += l2;
    }
    const step = solve(H, g);
    w = w.map((wi, i) => wi + step[i]!);
    if (Math.max(...step.map(Math.abs)) < 1e-7) break;
  }
  return w;
}

function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]!]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[piv]![c]!)) piv = r;
    [M[c], M[piv]] = [M[piv]!, M[c]!];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r]![c]! / M[c]![c]!;
      for (let j = c; j <= n; j++) M[r]![j] -= f * M[c]![j]!;
    }
  }
  return M.map((r, i) => r[n]! / r[i]!);
}

export function logLoss(w: number[], X: number[][], y: number[]): number {
  let s = 0;
  for (let i = 0; i < X.length; i++) {
    const p = Math.min(1 - 1e-9, Math.max(1e-9, logistic(w, X[i]!)));
    s -= y[i]! * Math.log(p) + (1 - y[i]!) * Math.log(1 - p);
  }
  return s / X.length;
}

/** صفوف تدريب البونص: مدخلات bonusX متجمعة على ماتشات الجولة، والبونص الحقيقي */
export function collectBonus(ds: ModelDataset, from: number, to: number, params: ModelParams): { X: number[][]; y: number[] } {
  const X: number[][] = [];
  const y: number[] = [];
  const posOf = new Map(ds.players.map((p) => [p.id, POSITION_BY_TYPE[p.type] ?? 'MID']));
  backtest(ds, from, to, {}, {
    params: { ...params, bonus: null },
    squads: 0,
    inspect: (_t, pr, a) => {
      const pos = posOf.get(pr.id)!;
      const x = new Array<number>(7).fill(0);
      for (const f of pr.next) {
        const v = bonusX(pos, f.p60, f.xg, f.xa, f.pCS, pr.rates.bps90, f.bonus);
        for (let i = 0; i < v.length; i++) x[i]! += v[i]!;
      }
      X.push(x);
      y.push(a?.bn ?? 0);
    },
  });
  return { X, y };
}

/** least squares عادي (مع L2 صغير) */
export function fitLinear(X: number[][], y: number[], l2 = 1e-3): number[] {
  const k = X[0]!.length;
  const A = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const b = new Array<number>(k).fill(0);
  for (let i = 0; i < X.length; i++) {
    const x = X[i]!;
    for (let a = 0; a < k; a++) {
      b[a] += x[a]! * y[i]!;
      for (let c = 0; c < k; c++) A[a]![c] += x[a]! * x[c]!;
    }
  }
  for (let a = 0; a < k; a++) A[a]![a] += l2 * X.length;
  return solve(A, b);
}
