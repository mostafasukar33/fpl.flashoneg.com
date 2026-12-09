/**
 * توقع نقط اللاعب: لكل ماتش بنحسب
 *   الدقايق (يبدأ / يكمل 60 / يدخل بديل) × نصيبه من xG وxA (مع shrinkage ناحية متوسط مركزه)
 *   × قوة الخصم (من موديل الفرق) + الكلين شيت والأهداف اللي دخلت + السيفز + الـ DC + الكروت + البونص.
 * وكل ده مضروب في احتمال إنه متاح (الإصابة/الإيقاف وتاريخ رجوعه من الخبر).
 */
import type { PlayerSlim } from '../fpl/types';
import { DEFAULT_DC_THRESHOLDS, POSITION_BY_TYPE, type Position, type ScoringConfig } from '../scoring/points';
import type { Fixture } from './data';
import type { FeatureState, PlayerFeatures } from './features';
import { baseRates, matchRates, type TeamStrength } from './teams';

export interface PositionPriors {
  xg90: number;
  xa90: number;
  sv90: number;
  dchPerStart: number;
  yc90: number;
  rc90: number;
  bn90: number;
}

/** وزن الـ shrinkage بالدقايق: لاعب لعب أقل من كده بيتشد ناحية متوسط مركزه */
export const SHRINK = { xMin: 450, svMin: 360, dcStarts: 4, cardMin: 900, bnMin: 600 };

export function computePriors(f: FeatureState, posOf: (id: number) => Position | undefined): Record<Position, PositionPriors> {
  const acc: Record<string, { min: number; st: number; xg: number; xa: number; sv: number; dch: number; yc: number; rc: number; bn: number }> = {};
  for (const p of Object.values(f.players)) {
    const pos = posOf(p.id);
    if (!pos || p.sMin < 90) continue;
    const a = (acc[pos] ??= { min: 0, st: 0, xg: 0, xa: 0, sv: 0, dch: 0, yc: 0, rc: 0, bn: 0 });
    a.min += p.sMin; a.st += p.sSt; a.xg += p.sXg; a.xa += p.sXa; a.sv += p.sSv; a.dch += p.sDch; a.yc += p.sYc; a.rc += p.sRc; a.bn += p.sBn;
  }
  const fallback: Record<Position, PositionPriors> = {
    GKP: { xg90: 0, xa90: 0.01, sv90: 2.8, dchPerStart: 0, yc90: 0.05, rc90: 0.005, bn90: 0.25 },
    DEF: { xg90: 0.04, xa90: 0.05, sv90: 0, dchPerStart: 0.35, yc90: 0.15, rc90: 0.007, bn90: 0.22 },
    MID: { xg90: 0.12, xa90: 0.1, sv90: 0, dchPerStart: 0.15, yc90: 0.15, rc90: 0.005, bn90: 0.22 },
    FWD: { xg90: 0.3, xa90: 0.09, sv90: 0, dchPerStart: 0.05, yc90: 0.12, rc90: 0.005, bn90: 0.3 },
  };
  const out = { ...fallback };
  for (const pos of Object.keys(acc) as Position[]) {
    const a = acc[pos]!;
    if (a.min < 9000) continue;
    const per90 = (x: number) => (x / a.min) * 90;
    out[pos] = {
      xg90: per90(a.xg),
      xa90: per90(a.xa),
      sv90: per90(a.sv),
      dchPerStart: a.st > 0 ? a.dch / a.st : fallback[pos].dchPerStart,
      yc90: per90(a.yc),
      rc90: per90(a.rc),
      bn90: per90(a.bn),
    };
  }
  return out;
}

export interface Rates {
  pStart: number;
  pSub: number;
  m60: number;
  startMin: number;
  xg90: number;
  xa90: number;
  sv90: number;
  dch: number;
  yc90: number;
  rc90: number;
  bn90: number;
}

/** معدلات اللاعب بعد الـ shrinkage (من غير الخصم ومن غير الإتاحة) */
export function playerRates(p: PlayerFeatures | undefined, pr: PositionPriors): Rates {
  if (!p || p.fOpp < 0.3) {
    // لاعب جديد أو ملعبش: احتمال بداية قليل لحد ما يبان
    return { pStart: 0.15, pSub: 0.2, m60: 0.7, startMin: 80, xg90: pr.xg90, xa90: pr.xa90, sv90: pr.sv90, dch: pr.dchPerStart, yc90: pr.yc90, rc90: pr.rc90, bn90: pr.bn90 * 0.8 };
  }
  const subs = Math.max(0, p.fApp - p.fSt);
  const pStart = clamp((p.fSt + 0.2) / (p.fOpp + 0.7), 0, 0.98);
  const pSub = clamp((subs + 0.1) / (Math.max(0, p.fOpp - p.fSt) + 0.8), 0, 0.95);
  const m60 = clamp((p.fM60 + 0.5) / (p.fSt + 0.6), 0, 1);
  const startMin = p.fSt > 0.2 ? clamp((p.fMin - 20 * subs) / p.fSt, 50, 90) : 80;
  const r = (x: number, prior90: number, k: number) => ((x + (prior90 * k) / 90) / (p.sMin + k)) * 90;
  return {
    pStart,
    pSub,
    m60,
    startMin,
    xg90: r(p.sXg, pr.xg90, SHRINK.xMin),
    xa90: r(p.sXa, pr.xa90, SHRINK.xMin),
    sv90: r(p.sSv, pr.sv90, SHRINK.svMin),
    dch: (p.sDch + pr.dchPerStart * SHRINK.dcStarts) / (p.sSt + SHRINK.dcStarts),
    yc90: r(p.sYc, pr.yc90, SHRINK.cardMin),
    rc90: r(p.sRc, pr.rc90, SHRINK.cardMin),
    bn90: r(p.sBn, pr.bn90, SHRINK.bnMin),
  };
}

function clamp(x: number, a: number, b: number) {
  return x < a ? a : x > b ? b : x;
}

/** E[floor(X / n)] لـ X ~ Poisson(lam) */
export function expFloorDiv(lam: number, n: number): number {
  if (lam <= 0) return 0;
  let p = Math.exp(-lam);
  let e = 0;
  for (let k = 0; k <= 40; k++) {
    if (k > 0) p *= lam / k;
    e += Math.floor(k / n) * p;
    if (k > lam && p < 1e-7) break;
  }
  return e;
}

export interface ScoringPts {
  goal: Record<Position, number>;
  assist: number;
  cs: Record<Position, number>;
  gc2: Record<Position, number>;
  save3: number;
  short: number;
  long: number;
  yc: number;
  rc: number;
  dc: Record<Position, number>;
}

export function scoringPts(cfg?: ScoringConfig | null): ScoringPts {
  const v = (k: string, pos: Position, d: number) => {
    const x = cfg?.[k];
    if (x === undefined || x === null) return d;
    return typeof x === 'number' ? x : x[pos] ?? d;
  };
  const per = (k: string, d: Record<Position, number>) => ({
    GKP: v(k, 'GKP', d.GKP), DEF: v(k, 'DEF', d.DEF), MID: v(k, 'MID', d.MID), FWD: v(k, 'FWD', d.FWD),
  });
  return {
    goal: per('goals_scored', { GKP: 10, DEF: 6, MID: 5, FWD: 4 }),
    assist: v('assists', 'MID', 3),
    cs: per('clean_sheets', { GKP: 4, DEF: 4, MID: 1, FWD: 0 }),
    gc2: per('goals_conceded', { GKP: -1, DEF: -1, MID: 0, FWD: 0 }),
    save3: v('saves', 'GKP', 1),
    short: v('short_play', 'MID', 1),
    long: v('long_play', 'MID', 2),
    yc: v('yellow_cards', 'MID', -1),
    rc: v('red_cards', 'MID', -3),
    dc: per('defensive_contribution', { GKP: 0, DEF: 2, MID: 2, FWD: 2 }),
  };
}

export interface FixturePrediction {
  fixture: number;
  opp: number;
  home: boolean;
  xp: number;
  pPlay: number;
  p60: number;
  mins: number;
  xg: number;
  xa: number;
  pCS: number;
  lamAgainst: number;
  saves: number;
  dcProb: number;
}

/** كل اللي بيتحسب مرة واحدة لكل فريق في كل ماتش (مش لكل لاعب) */
export interface FixtureContext {
  fixture: number;
  opp: number;
  home: boolean;
  lamFor: number;
  lamAg: number;
  rAtt: number;
  rDef: number;
  pCS: number;
  baseCS: number;
  gcHalf: number;
}

export function fixtureContext(s: TeamStrength, team: number, fx: Fixture): FixtureContext {
  const home = fx.home === team;
  const rates = matchRates(s, fx.home, fx.away);
  const lamFor = home ? rates.home : rates.away;
  const lamAg = home ? rates.away : rates.home;
  const base = baseRates(s, team);
  return {
    fixture: fx.id,
    opp: home ? fx.away : fx.home,
    home,
    lamFor,
    lamAg,
    rAtt: lamFor / base.for,
    rDef: lamAg / base.against,
    pCS: Math.exp(-lamAg),
    baseCS: Math.exp(-base.against),
    gcHalf: expFloorDiv(lamAg, 2),
  };
}

export function predictWithContext(r: Rates, pos: Position, c: FixtureContext, pts: ScoringPts, avail: number): FixturePrediction {
  const pStart = r.pStart * avail;
  const pPlay = pStart + (avail - pStart) * r.pSub;
  const p60 = pStart * r.m60;
  const mins = pStart * r.startMin + (avail - pStart) * r.pSub * 20;
  const xg = r.xg90 * c.rAtt * (mins / 90);
  const xa = r.xa90 * c.rAtt * (mins / 90);
  let xp = (pPlay - p60) * pts.short + p60 * pts.long;
  xp += xg * pts.goal[pos] + xa * pts.assist;
  xp += p60 * c.pCS * pts.cs[pos];
  if (pts.gc2[pos]) xp += p60 * c.gcHalf * pts.gc2[pos];
  let saves = 0;
  if (pos === 'GKP') {
    saves = r.sv90 * c.rDef * (mins / 90);
    xp += expFloorDiv(saves, 3) * pts.save3;
  }
  const dcProb = DEFAULT_DC_THRESHOLDS[pos] !== undefined ? r.dch * pStart : 0;
  xp += dcProb * pts.dc[pos];
  xp += (r.yc90 * pts.yc + r.rc90 * pts.rc) * (mins / 90);
  const adj = pos === 'GKP' || pos === 'DEF' ? Math.sqrt(c.pCS / c.baseCS) : Math.sqrt(c.rAtt);
  xp += r.bn90 * (mins / 90) * adj;
  return { fixture: c.fixture, opp: c.opp, home: c.home, xp, pPlay, p60, mins, xg, xa, pCS: c.pCS, lamAgainst: c.lamAg, saves, dcProb };
}

/** توقع لاعب في ماتش واحد. avail = احتمال إنه متاح (من 0 لـ 1) */
export function predictFixture(r: Rates, pos: Position, team: number, fx: Fixture, s: TeamStrength, pts: ScoringPts, avail: number): FixturePrediction {
  return predictWithContext(r, pos, fixtureContext(s, team, fx), pts, avail);
}

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

/** تاريخ الرجوع من خبر زي "Expected back 20 Dec" أو "Suspended until 20 Dec" */
export function returnDate(news: string, now: Date): Date | null {
  const m = /(?:expected back|until)\s+(\d{1,2})\s+([a-z]{3})/i.exec(news);
  if (!m) return null;
  const mon = MONTHS[m[2]!.toLowerCase()];
  if (mon === undefined) return null;
  let d = new Date(Date.UTC(now.getUTCFullYear(), mon, Number(m[1])));
  if (d.getTime() < now.getTime() - 60 * 86400000) d = new Date(Date.UTC(now.getUTCFullYear() + 1, mon, Number(m[1])));
  return d;
}

/**
 * احتمال إن اللاعب يبقى متاح في كل جولة من الأفق.
 * deadlines: ديدلاين كل جولة (بالترتيب، أول واحدة هي الجولة الجاية).
 */
export function availability(p: Pick<PlayerSlim, 'status' | 'chance_of_playing_next_round' | 'news'>, deadlines: string[], now: Date): number[] {
  const c = p.chance_of_playing_next_round;
  const st = p.status;
  return deadlines.map((dl, k) => {
    if (st === 'a') return c === null || c === undefined ? 1 : Math.max(c / 100, k === 0 ? 0 : 0.75);
    if (st === 'u') return 0;
    if (st === 'n') return k === 0 ? 0 : 1;
    if (st === 'd') {
      const cc = (c ?? 50) / 100;
      return k === 0 ? cc : k === 1 ? Math.min(1, cc + 0.25) : 1;
    }
    // i أو s
    const back = returnDate(p.news ?? '', now);
    if (back) {
      // الجولة بتتلعب بعد الديدلاين بيوم أو اتنين
      const playAt = Date.parse(dl) + 36 * 3600000;
      if (playAt < back.getTime()) return 0;
      return k === 0 ? (c ?? 0) / 100 || 0.6 : 0.8;
    }
    if (k === 0) return (c ?? 0) / 100;
    return st === 's' ? 0.9 : [0, 0.25, 0.45, 0.6, 0.7, 0.75][k] ?? 0.75;
  });
}

export interface Projection {
  id: number;
  team: number;
  pos: Position;
  /** النقط المتوقعة لكل جولة في الأفق (نفس ترتيب gws) */
  xp: number[];
  /** تفاصيل الجولة الجاية (لكل ماتش) */
  next: FixturePrediction[];
  rates: Rates;
  avail: number[];
}

export interface ProjectInput {
  players: PlayerSlim[];
  features: FeatureState;
  strength: TeamStrength;
  fixtures: Fixture[];
  /** الجولات اللي هنتوقعها بالترتيب، مع الديدلاين بتاعها */
  gws: { id: number; deadline: string }[];
  scoring?: ScoringConfig | null;
  now?: Date;
  /** في الـ backtest مفيش تاريخ للإصابات، فكل اللعيبة متاحين */
  ignoreAvailability?: boolean;
}

export function project(i: ProjectInput): Projection[] {
  const pts = scoringPts(i.scoring);
  const posOf = new Map(i.players.map((p) => [p.id, POSITION_BY_TYPE[p.element_type] ?? 'MID']));
  const priors = computePriors(i.features, (id) => posOf.get(id));
  const now = i.now ?? new Date();
  const deadlines = i.gws.map((g) => g.deadline);
  // سياق كل ماتش لكل فريق في كل جولة (مرة واحدة)
  const ctxByGwTeam = i.gws.map((g) => {
    const m = new Map<number, FixtureContext[]>();
    for (const f of i.fixtures) {
      if (f.event !== g.id) continue;
      for (const team of [f.home, f.away]) (m.get(team) ?? m.set(team, []).get(team)!).push(fixtureContext(i.strength, team, f));
    }
    return m;
  });
  return i.players.map((p) => {
    const pos = posOf.get(p.id)!;
    const rates = playerRates(i.features.players[p.id], priors[pos]);
    const avail = i.ignoreAvailability ? deadlines.map(() => 1) : availability(p, deadlines, now);
    let next: FixturePrediction[] = [];
    const xp = i.gws.map((_g, k) => {
      const a = avail[k]!;
      const ctxs = ctxByGwTeam[k]!.get(p.team) ?? [];
      if (a <= 0) {
        if (k === 0) next = ctxs.map((c) => predictWithContext(rates, pos, c, pts, 0));
        return 0;
      }
      let sum = 0;
      const preds = ctxs.map((c) => predictWithContext(rates, pos, c, pts, a));
      for (const x of preds) sum += x.xp;
      if (k === 0) next = preds;
      return sum;
    });
    return { id: p.id, team: p.team, pos, xp, next, rates, avail };
  });
}
