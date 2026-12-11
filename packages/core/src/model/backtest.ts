/**
 * الـ backtest: لكل جولة t، الموديل بيتعلم من الجولات اللي قبلها بس ويتوقع t، وبنقارن بالنقط الحقيقية.
 * الـ baselines: الفورم (متوسط آخر 4 جولات) والمتوسط في الموسم (نقط ÷ جولات فريقه).
 */
import type { PlayerSlim } from '../fpl/types';
import type { Fixture, PlayerGw, TeamMatch } from './data';
import { addGameweek, emptyFeatures, type FeatureState } from './features';
import { project, type Projection } from './predict';
import { fitTeamStrength, type FitOptions } from './teams';
import { rng } from './montecarlo';
import { PARAMS, type ModelParams } from './params';

export interface ModelDataset {
  players: { id: number; team: number; type: number; name: string }[];
  fixtures: Fixture[];
  gws: Record<number, PlayerGw[]>;
  teams: TeamMatch[];
  teamIds: number[];
  prior?: FitOptions['prior'];
  /** فريق كل لاعب في كل جولة لعب فيها (المواسم اللي فاتت: للمنتقلين في نص الموسم) */
  teamByGw?: Record<number, Record<number, number>>;
  /** عدد اللي ماسكين كل لاعب في كل جولة (للفرق العشوائية الواقعية) */
  ownByGw?: Record<number, Record<number, number>>;
  /** ترتيب البلنتيات (المواسم اللي فاتت: آخر الموسم) */
  setPieces?: Record<number, { pen: number | null; corner: number | null; dfk: number | null }>;
  /** اسم كل فريق (لربط أسعار المراهنات) */
  teamNames?: Record<number, string>;
  /** الأهداف المتوقعة من أسعار المراهنات لكل ماتش (D31) */
  market?: Record<number, [number, number]>;
}

export interface Metrics {
  n: number;
  mae: number;
  rmse: number;
  spearman: number;
  /** متوسط النقط الحقيقية لأعلى 20 في التوقع */
  top20: number;
  bias: number;
}

export interface BacktestGw {
  gw: number;
  model: Metrics;
  form: Metrics;
  ppg: Metrics;
}

/** نقط الكابتن: النقط الحقيقية للاعب اللي الموديل حطه رقم 1 */
export interface CaptainMetrics {
  /** متوسط النقط الحقيقية لأعلى لاعب في التوقع من كل اللعيبة (لكل جولة) */
  top1: number;
  /** متوسط النقط الحقيقية للكابتن اللي الموديل بيختاره من فرق عشوائية واقعية (15 لاعب بالملكية) */
  squad: number;
  /** عدد الجولات */
  gws: number;
  /** عدد الفرق العشوائية في الجولة */
  squads: number;
}

export interface BacktestResult {
  from: number;
  to: number;
  captain: { model: CaptainMetrics; form: CaptainMetrics; ppg: CaptainMetrics };
  /** متوسط نقط أعلى 20 في التوقع، محسوب لكل جولة لوحدها وبعدين المتوسط (ده "أحسن 20" في القاعدة الذهبية) */
  top20PerGw: { model: number; form: number; ppg: number };
  perGw: BacktestGw[];
  overall: { model: Metrics; form: Metrics; ppg: Metrics };
  /** المعايرة: التوقعات مقسمة لشرايح، ولكل شريحة متوسط التوقع ومتوسط الحقيقي */
  calibration: { lo: number; hi: number; n: number; predicted: number; actual: number }[];
}

function ranks(a: number[]): number[] {
  const idx = a.map((v, i) => [v, i] as const).sort((x, y) => x[0] - y[0]);
  const r = new Array<number>(a.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1]![0] === idx[i]![0]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k]![1]] = avg;
    i = j + 1;
  }
  return r;
}

function pearson(a: number[], b: number[]): number {
  const n = a.length;
  const ma = a.reduce((x, y) => x + y, 0) / n;
  const mb = b.reduce((x, y) => x + y, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i]! - ma) * (b[i]! - mb);
    da += (a[i]! - ma) ** 2;
    db += (b[i]! - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : 0;
}

export function metrics(pred: number[], actual: number[]): Metrics {
  const n = pred.length;
  let ae = 0;
  let se = 0;
  let b = 0;
  for (let i = 0; i < n; i++) {
    const e = pred[i]! - actual[i]!;
    ae += Math.abs(e);
    se += e * e;
    b += e;
  }
  const order = pred.map((p, i) => [p, i] as const).sort((x, y) => y[0] - x[0]).slice(0, 20);
  return {
    n,
    mae: ae / n,
    rmse: Math.sqrt(se / n),
    spearman: pearson(ranks(pred), ranks(actual)),
    top20: order.reduce((a, [, i]) => a + actual[i]!, 0) / Math.max(1, order.length),
    bias: b / n,
  };
}

const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

function teamFixtureCount(fixtures: Fixture[], gw: number): Map<number, number> {
  const m = new Map<number, number>();
  for (const f of fixtures) {
    if (f.event !== gw) continue;
    m.set(f.home, (m.get(f.home) ?? 0) + 1);
    m.set(f.away, (m.get(f.away) ?? 0) + 1);
  }
  return m;
}

/** فريق اللاعب وقت التوقع: آخر فريق لعب له قبل الجولة دي (ولو مفيش، فريقه في البيانات) */
export function teamAt(ds: ModelDataset, id: number, beforeGw: number, fallback: number): number {
  if (!ds.teamByGw) return fallback;
  for (let g = beforeGw - 1; g >= 1; g--) {
    const t = ds.teamByGw[g]?.[id];
    if (t !== undefined) return t;
  }
  return ds.teamByGw[beforeGw]?.[id] ?? fallback;
}

const SQUAD_SHAPE: [number, number][] = [[1, 2], [2, 5], [3, 5], [4, 3]];

/**
 * فرق عشوائية "واقعية": 15 لاعب (2 حراس و5 دفاع و5 وسط و3 هجوم، و3 بالكتير من كل فريق)، والاختيار بالملكية لو موجودة.
 * بترجع لكل فريق قايمة أماكن اللعيبة في pool. ثابتة بالـ seed عشان المقارنة بين موديلين تبقى على نفس الفرق.
 */
export function randomSquads(
  pool: { team: number; type: number; own: number }[],
  count: number,
  seed: number,
): number[][] {
  const r = rng(seed);
  const byType = new Map<number, number[]>();
  pool.forEach((p, i) => (byType.get(p.type) ?? byType.set(p.type, []).get(p.type)!).push(i));
  const out: number[][] = [];
  for (let s = 0; s < count; s++) {
    const squad: number[] = [];
    const perTeam = new Map<number, number>();
    for (const [type, need] of SQUAD_SHAPE) {
      const cand = (byType.get(type) ?? []).slice();
      let got = 0;
      for (let tries = 0; got < need && tries < 400 && cand.length; tries++) {
        let tot = 0;
        for (const i of cand) tot += pool[i]!.own + 1;
        let u = r() * tot;
        let k = 0;
        for (; k < cand.length - 1; k++) {
          u -= pool[cand[k]!]!.own + 1;
          if (u <= 0) break;
        }
        const i = cand[k]!;
        cand.splice(k, 1);
        const t = pool[i]!.team;
        if ((perTeam.get(t) ?? 0) >= 3) continue;
        perTeam.set(t, (perTeam.get(t) ?? 0) + 1);
        squad.push(i);
        got++;
      }
    }
    out.push(squad);
  }
  return out;
}

/** المواصفات لحد جولة معينة (من غير الجولة نفسها) */
export function featuresUpTo(ds: ModelDataset, beforeGw: number): FeatureState {
  const st = emptyFeatures();
  const playerTeam = new Map(ds.players.map((p) => [p.id, p.team]));
  for (let g = 1; g < beforeGw; g++) {
    addGameweek(st, g, ds.gws[g] ?? [], teamFixtureCount(ds.fixtures, g), playerTeam);
  }
  return st;
}

export interface BacktestOptions {
  /** عدد الفرق العشوائية في كل جولة لمقياس الكابتن (0 = من غيره) */
  squads?: number;
  /** الإعدادات اللي بنختبرها (الافتراضي: المتدربة) */
  params?: ModelParams;
  /** بيتنادى لكل توقع داخل في القياس (للتحليل في سكريبت التدريب) */
  inspect?: (t: number, pr: Projection, actual: PlayerGw | undefined, features: FeatureState) => void;
  /** للتجارب بس (D62): توقع بديل لكل لاعب بدل توقع الموديل (دمج مع xP بتاع FPL أو موديل متعلم). undefined = توقع الموديل */
  adjust?: (t: number, pr: Projection) => number | undefined;
}

export function backtest(ds: ModelDataset, from: number, to: number, fit: Partial<FitOptions> = {}, opts: BacktestOptions = {}): BacktestResult {
  const nSquads = opts.squads ?? 100;
  const params = opts.params ?? PARAMS;
  const base: PlayerSlim[] = ds.players.map((p) => ({
    id: p.id, web_name: p.name, team: p.team, element_type: p.type, now_cost: 50, cost_change_start: 0, cost_change_event: 0,
    status: 'a', chance_of_playing_next_round: null, chance_of_playing_this_round: null, news: '', news_added: null,
    selected_by_percent: '0', form: '0', ep_next: null, event_points: 0, total_points: 0,
  }));
  const typeOf = new Map(ds.players.map((p) => [p.id, p.type]));
  const playerTeam = new Map(ds.players.map((p) => [p.id, p.team]));
  const penOrder = ds.setPieces ? Object.fromEntries(Object.entries(ds.setPieces).map(([id, v]) => [id, v.pen])) : undefined;
  const st = emptyFeatures(params.hl);
  const perGw: BacktestGw[] = [];
  const all = { model: [] as number[], form: [] as number[], ppg: [] as number[], actual: [] as number[] };
  const cap: { model: [number, number]; form: [number, number]; ppg: [number, number]; gws: number } = { model: [0, 0], form: [0, 0], ppg: [0, 0], gws: 0 };
  const startsByGw = new Map<number, Set<number>>();
  for (const [g, rows] of Object.entries(ds.gws)) startsByGw.set(Number(g), new Set(rows.filter((r) => r.st > 0).map((r) => r.id)));
  for (let t = 1; t <= to; t++) {
    if (t >= from) {
      const strength = fitTeamStrength(ds.teams, ds.teamIds, { forGw: t, prior: ds.prior, ...params.fit, ...fit });
      const slim = ds.teamByGw ? base.map((p) => ({ ...p, team: teamAt(ds, p.id, t, p.team) })) : base;
      const proj = project({ players: slim, features: st, strength, fixtures: ds.fixtures, gws: [{ id: t, deadline: '2000-01-01T00:00:00Z' }], ignoreAvailability: true, params, penOrder, market: ds.market });
      const actualRows = new Map((ds.gws[t] ?? []).map((r) => [r.id, r.pts]));
      const fullRows = opts.inspect ? new Map((ds.gws[t] ?? []).map((r) => [r.id, r])) : null;
      // اللعيبة اللي بدأت ماتش على الأقل في آخر 3 جولات (نفس المجموعة للموديل والـ baselines)
      const pool = new Set<number>();
      for (let g = t - 3; g < t; g++) for (const id of startsByGw.get(g) ?? []) pool.add(id);
      const fx = teamFixtureCount(ds.fixtures, t);
      const m: number[] = [];
      const f: number[] = [];
      const pp: number[] = [];
      const a: number[] = [];
      const meta: { team: number; type: number; own: number }[] = [];
      const own = ds.ownByGw?.[t - 1] ?? ds.ownByGw?.[t] ?? {};
      for (const pr of proj) {
        if (!pool.has(pr.id) || !(fx.get(pr.team) ?? 0)) continue;
        const feat = st.players[pr.id];
        const last = feat?.last.slice(-4) ?? [];
        m.push(opts.adjust?.(t, pr) ?? pr.xp[0]!);
        f.push(last.length ? last.reduce((x, y) => x + y, 0) / last.length : 0);
        pp.push(feat && feat.seasonGws ? feat.seasonPts / feat.seasonGws : 0);
        a.push(actualRows.get(pr.id) ?? 0);
        meta.push({ team: pr.team, type: typeOf.get(pr.id) ?? 3, own: own[pr.id] ?? 0 });
        if (opts.inspect) opts.inspect(t, pr, fullRows!.get(pr.id), st);
      }
      perGw.push({ gw: t, model: metrics(m, a), form: metrics(f, a), ppg: metrics(pp, a) });
      all.model.push(...m);
      all.form.push(...f);
      all.ppg.push(...pp);
      all.actual.push(...a);
      if (a.length) {
        cap.gws++;
        const squads = nSquads ? randomSquads(meta, nSquads, 1000 + t) : [];
        for (const [k, pred] of [['model', m], ['form', f], ['ppg', pp]] as const) {
          let best = 0;
          for (let i = 1; i < pred.length; i++) if (pred[i]! > pred[best]!) best = i;
          cap[k][0] += a[best]!;
          let sq = 0;
          for (const s of squads) {
            let b = s[0]!;
            for (const i of s) if (pred[i]! > pred[b]!) b = i;
            sq += a[b]!;
          }
          if (squads.length) cap[k][1] += sq / squads.length;
        }
      }
    }
    addGameweek(st, t, ds.gws[t] ?? [], teamFixtureCount(ds.fixtures, t), playerTeam);
  }
  const capOf = (k: 'model' | 'form' | 'ppg'): CaptainMetrics => ({
    top1: cap.gws ? cap[k][0] / cap.gws : 0,
    squad: cap.gws ? cap[k][1] / cap.gws : 0,
    gws: cap.gws,
    squads: nSquads,
  });
  const bins = [0, 1, 2, 3, 4, 5, 6, 8, 100];
  const calibration = bins.slice(0, -1).map((lo, i) => {
    const hi = bins[i + 1]!;
    const idx = all.model.map((p, j) => [p, j] as const).filter(([p]) => p >= lo && p < hi).map(([, j]) => j);
    const mean = (arr: number[]) => (idx.length ? idx.reduce((s, j) => s + arr[j]!, 0) / idx.length : 0);
    return { lo, hi, n: idx.length, predicted: mean(all.model), actual: mean(all.actual) };
  });
  return {
    from,
    to,
    captain: { model: capOf('model'), form: capOf('form'), ppg: capOf('ppg') },
    top20PerGw: {
      model: avg(perGw.map((g) => g.model.top20)),
      form: avg(perGw.map((g) => g.form.top20)),
      ppg: avg(perGw.map((g) => g.ppg.top20)),
    },
    perGw,
    overall: { model: metrics(all.model, all.actual), form: metrics(all.form, all.actual), ppg: metrics(all.ppg, all.actual) },
    calibration,
  };
}
