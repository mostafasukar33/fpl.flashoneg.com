/**
 * الـ backtest: لكل جولة t، الموديل بيتعلم من الجولات اللي قبلها بس ويتوقع t، وبنقارن بالنقط الحقيقية.
 * الـ baselines: الفورم (متوسط آخر 4 جولات) والمتوسط في الموسم (نقط ÷ جولات فريقه).
 */
import type { PlayerSlim } from '../fpl/types';
import type { Fixture, PlayerGw, TeamMatch } from './data';
import { addGameweek, emptyFeatures, type FeatureState } from './features';
import { project } from './predict';
import { fitTeamStrength, type FitOptions } from './teams';

export interface ModelDataset {
  players: { id: number; team: number; type: number; name: string }[];
  fixtures: Fixture[];
  gws: Record<number, PlayerGw[]>;
  teams: TeamMatch[];
  teamIds: number[];
  prior?: FitOptions['prior'];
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

export interface BacktestResult {
  from: number;
  to: number;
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

function teamFixtureCount(fixtures: Fixture[], gw: number): Map<number, number> {
  const m = new Map<number, number>();
  for (const f of fixtures) {
    if (f.event !== gw) continue;
    m.set(f.home, (m.get(f.home) ?? 0) + 1);
    m.set(f.away, (m.get(f.away) ?? 0) + 1);
  }
  return m;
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

export function backtest(ds: ModelDataset, from: number, to: number, fit: Partial<FitOptions> = {}): BacktestResult {
  const slim: PlayerSlim[] = ds.players.map((p) => ({
    id: p.id, web_name: p.name, team: p.team, element_type: p.type, now_cost: 50, cost_change_start: 0, cost_change_event: 0,
    status: 'a', chance_of_playing_next_round: null, chance_of_playing_this_round: null, news: '', news_added: null,
    selected_by_percent: '0', form: '0', ep_next: null, event_points: 0, total_points: 0,
  }));
  const playerTeam = new Map(ds.players.map((p) => [p.id, p.team]));
  const st = emptyFeatures();
  const perGw: BacktestGw[] = [];
  const all = { model: [] as number[], form: [] as number[], ppg: [] as number[], actual: [] as number[] };
  const startsByGw = new Map<number, Set<number>>();
  for (const [g, rows] of Object.entries(ds.gws)) startsByGw.set(Number(g), new Set(rows.filter((r) => r.st > 0).map((r) => r.id)));
  for (let t = 1; t <= to; t++) {
    if (t >= from) {
      const strength = fitTeamStrength(ds.teams, ds.teamIds, { forGw: t, prior: ds.prior, ...fit });
      const proj = project({ players: slim, features: st, strength, fixtures: ds.fixtures, gws: [{ id: t, deadline: '2000-01-01T00:00:00Z' }], ignoreAvailability: true });
      const actualRows = new Map((ds.gws[t] ?? []).map((r) => [r.id, r.pts]));
      // اللعيبة اللي بدأت ماتش على الأقل في آخر 3 جولات (نفس المجموعة للموديل والـ baselines)
      const pool = new Set<number>();
      for (let g = t - 3; g < t; g++) for (const id of startsByGw.get(g) ?? []) pool.add(id);
      const fx = teamFixtureCount(ds.fixtures, t);
      const m: number[] = [];
      const f: number[] = [];
      const pp: number[] = [];
      const a: number[] = [];
      for (const pr of proj) {
        if (!pool.has(pr.id) || !(fx.get(pr.team) ?? 0)) continue;
        const feat = st.players[pr.id];
        const last = feat?.last.slice(-4) ?? [];
        m.push(pr.xp[0]!);
        f.push(last.length ? last.reduce((x, y) => x + y, 0) / last.length : 0);
        pp.push(feat && feat.seasonGws ? feat.seasonPts / feat.seasonGws : 0);
        a.push(actualRows.get(pr.id) ?? 0);
      }
      perGw.push({ gw: t, model: metrics(m, a), form: metrics(f, a), ppg: metrics(pp, a) });
      all.model.push(...m);
      all.form.push(...f);
      all.ppg.push(...pp);
      all.actual.push(...a);
    }
    addGameweek(st, t, ds.gws[t] ?? [], teamFixtureCount(ds.fixtures, t), playerTeam);
  }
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
    perGw,
    overall: { model: metrics(all.model, all.actual), form: metrics(all.form, all.actual), ppg: metrics(all.ppg, all.actual) },
    calibration,
  };
}
