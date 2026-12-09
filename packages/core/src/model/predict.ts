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
import { PARAMS, type BonusParams, type ModelParams } from './params';

export interface PositionPriors {
  xg90: number;
  xa90: number;
  sv90: number;
  dchPerStart: number;
  yc90: number;
  rc90: number;
  bn90: number;
  bps90: number;
}

/** وزن الـ shrinkage بالدقايق: لاعب لعب أقل من كده بيتشد ناحية متوسط مركزه */
export const SHRINK = PARAMS.shrink;

export function computePriors(f: FeatureState, posOf: (id: number) => Position | undefined): Record<Position, PositionPriors> {
  const acc: Record<string, { min: number; st: number; xg: number; xa: number; sv: number; dch: number; yc: number; rc: number; bn: number; bps: number }> = {};
  for (const p of Object.values(f.players)) {
    const pos = posOf(p.id);
    if (!pos || p.sMin < 90) continue;
    const a = (acc[pos] ??= { min: 0, st: 0, xg: 0, xa: 0, sv: 0, dch: 0, yc: 0, rc: 0, bn: 0, bps: 0 });
    a.min += p.sMin; a.st += p.sSt; a.xg += p.sXg; a.xa += p.sXa; a.sv += p.sSv; a.dch += p.sDch; a.yc += p.sYc; a.rc += p.sRc; a.bn += p.sBn;
    a.bps += p.sBps ?? 0;
  }
  const fallback: Record<Position, PositionPriors> = {
    GKP: { xg90: 0, xa90: 0.01, sv90: 2.8, dchPerStart: 0, yc90: 0.05, rc90: 0.005, bn90: 0.25, bps90: 20 },
    DEF: { xg90: 0.04, xa90: 0.05, sv90: 0, dchPerStart: 0.35, yc90: 0.15, rc90: 0.007, bn90: 0.22, bps90: 18 },
    MID: { xg90: 0.12, xa90: 0.1, sv90: 0, dchPerStart: 0.15, yc90: 0.15, rc90: 0.005, bn90: 0.22, bps90: 15 },
    FWD: { xg90: 0.3, xa90: 0.09, sv90: 0, dchPerStart: 0.05, yc90: 0.12, rc90: 0.005, bn90: 0.3, bps90: 13 },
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
      bps90: a.bps > 0 ? per90(a.bps) : fallback[pos].bps90,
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
  bps90: number;
}

/** معدلات اللاعب بعد الـ shrinkage (من غير الخصم ومن غير الإتاحة) */
export function playerRates(p: PlayerFeatures | undefined, pr: PositionPriors, params: ModelParams = PARAMS): Rates {
  const SH = params.shrink;
  if (!p || p.fOpp < 0.3) {
    // لاعب جديد أو ملعبش: احتمال بداية قليل لحد ما يبان
    return { pStart: 0.15, pSub: 0.2, m60: 0.7, startMin: 80, xg90: pr.xg90, xa90: pr.xa90, sv90: pr.sv90, dch: pr.dchPerStart, yc90: pr.yc90, rc90: pr.rc90, bn90: pr.bn90 * 0.8, bps90: pr.bps90 * 0.9 };
  }
  const subs = Math.max(0, p.fApp - p.fSt);
  const mp = params.minutes;
  const pOld = clamp((p.fSt + 0.2) / (p.fOpp + 0.7), 0, 0.98);
  const bl = mp?.blend ?? 1;
  const pNew = mp ? logistic(mp.start, minutesX(p)) : pOld;
  // up: أقصى زيادة مسموحة للمتعلم فوق القديم (الروتيشن عند النجوم بيخلي الزيادة مخاطرة)
  const pL = mp?.up !== undefined ? Math.min(pNew, pOld + mp.up) : pNew;
  const pStart = mp ? clamp(bl * pL + (1 - bl) * pOld, 0.01, 0.98) : pOld;
  const [sa, sb] = mp?.sub ?? [0.1, 0.8];
  const [ma, mb] = mp?.m60 ?? [0.5, 0.6];
  const pSub = clamp((subs + sa) / (Math.max(0, p.fOpp - p.fSt) + sb), 0, 0.95);
  const m60 = clamp((p.fM60 + ma) / (p.fSt + mb), 0, 1);
  const startMin = p.fSt > 0.2 ? clamp((p.fMin - 20 * subs) / p.fSt, 50, 90) : 80;
  const r = (x: number, prior90: number, k: number) => ((x + (prior90 * k) / 90) / (p.sMin + k)) * 90;
  return {
    pStart,
    pSub,
    m60,
    startMin,
    xg90: r(p.sXg, pr.xg90, SH.xMin),
    xa90: r(p.sXa, pr.xa90, SH.xMin),
    sv90: r(p.sSv, pr.sv90, SH.svMin),
    dch: (p.sDch + pr.dchPerStart * SH.dcStarts) / (p.sSt + SH.dcStarts),
    yc90: r(p.sYc, pr.yc90, SH.cardMin),
    rc90: r(p.sRc, pr.rc90, SH.cardMin),
    bn90: r(p.sBn, pr.bn90, SH.bnMin),
    bps90: r(p.sBps ?? 0, pr.bps90, SH.bnMin),
  };
}

/**
 * مدخلات موديل البداية المتعلم: [1، نسبة البداية السريعة، نسبة البداية البطيئة، بدأ آخر جولة، اللي قبلها، اللي قبلها،
 * (البطيئة × مبدأش آخر جولة) عشان الأساسي اللي اتشال مرة يرجع غالبًا، بدأ الـ 3 الأخيرين، نسبة دقايقه البطيئة]
 */
export function minutesX(p: PlayerFeatures): number[] {
  const fr = p.fOpp > 0 ? p.fSt / p.fOpp : 0;
  const sr = p.sOpp > 0 ? Math.min(1, p.sSt / p.sOpp) : fr;
  const ls = p.ls ?? [];
  const l1 = ls[ls.length - 1] ?? fr;
  const l2 = ls[ls.length - 2] ?? l1;
  const l3 = ls[ls.length - 3] ?? l2;
  const ms = p.sOpp > 0 ? Math.min(1, p.sMin / (90 * p.sOpp)) : 0;
  return [1, Math.min(1, fr), sr, l1, l2, l3, sr * (1 - l1), l1 * l2 * l3, ms];
}

export function logistic(w: number[], x: number[]): number {
  let z = 0;
  for (let i = 0; i < w.length; i++) z += w[i]! * (x[i] ?? 0);
  return 1 / (1 + Math.exp(-z));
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
  /** البونص المتوقع في الماتش */
  bonus: number;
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

/**
 * mkt: الأهداف المتوقعة من أسعار المراهنات [صاحب الأرض، الضيف] لو موجودة، وw وزنها (D31).
 * الدمج في الـ log: exp((1−w)·log(موديلنا) + w·log(السوق)).
 */
export function fixtureContext(s: TeamStrength, team: number, fx: Fixture, mkt?: [number, number] | null, w = 0, wDef = w): FixtureContext {
  const home = fx.home === team;
  const rates = matchRates(s, fx.home, fx.away);
  const mix = (model: number, m: number | undefined, k: number) => (m && k > 0 ? Math.exp((1 - k) * Math.log(model) + k * Math.log(m)) : model);
  const lamFor = mix(home ? rates.home : rates.away, mkt ? (home ? mkt[0] : mkt[1]) : undefined, w);
  const lamAg = mix(home ? rates.away : rates.home, mkt ? (home ? mkt[1] : mkt[0]) : undefined, wDef);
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

/**
 * مدخلات موديل البونص (لماتش واحد): [p60، xG، xA، p60×كلين شيت (حارس/دفاع)، p60×كلين شيت (وسط)، p60×BPS لكل 90 ÷ 30، البونص بالطريقة القديمة]
 * البونص المتعلم = مجموع (المعامل × المدخل)، ومش أقل من صفر.
 */
export function bonusX(pos: Position, p60: number, xg: number, xa: number, pCS: number, bps90: number, oldBonus: number): number[] {
  const dg = pos === 'GKP' || pos === 'DEF' ? 1 : 0;
  return [p60, xg, xa, p60 * pCS * dg, p60 * pCS * (pos === 'MID' ? 1 : 0), (p60 * bps90) / 30, oldBonus];
}

export function predictWithContext(r: Rates, pos: Position, c: FixtureContext, pts: ScoringPts, avail: number, bp: BonusParams | null = PARAMS.bonus): FixturePrediction {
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
  const oldBonus = r.bn90 * (mins / 90) * adj;
  let bonus = oldBonus;
  if (bp) {
    const x = bonusX(pos, p60, xg, xa, c.pCS, r.bps90, oldBonus);
    bonus = 0;
    for (let i = 0; i < x.length; i++) bonus += (bp.coef[i] ?? 0) * x[i]!;
    if (bonus < 0) bonus = 0;
  }
  xp += bonus;
  return { fixture: c.fixture, opp: c.opp, home: c.home, xp, pPlay, p60, mins, xg, xa, pCS: c.pCS, lamAgainst: c.lamAg, saves, dcProb, bonus };
}

/** توقع لاعب في ماتش واحد. avail = احتمال إنه متاح (من 0 لـ 1) */
export function predictFixture(r: Rates, pos: Position, team: number, fx: Fixture, s: TeamStrength, pts: ScoringPts, avail: number, bp: BonusParams | null = PARAMS.bonus): FixturePrediction {
  return predictWithContext(r, pos, fixtureContext(s, team, fx), pts, avail, bp);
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
  /** تفاصيل كل جولة في الأفق (لو keepFixtures)، للـ Monte Carlo بتاع التريبل كابتن (المرحلة 8) */
  byGw?: FixturePrediction[][];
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
  /** الإعدادات (الافتراضي: المتدربة) */
  params?: ModelParams;
  /** ترتيب البلنتيات لكل لاعب (1 = المسدد الأول) */
  penOrder?: Record<number, number | null>;
  /** الأهداف المتوقعة من أسعار المراهنات لكل ماتش (D31) */
  market?: Record<number, [number, number]>;
  /** احتفظ بتفاصيل الماتشات لكل جولة في الأفق (مش الجاية بس) */
  keepFixtures?: boolean;
}

export function project(i: ProjectInput): Projection[] {
  const pts = scoringPts(i.scoring);
  const posOf = new Map(i.players.map((p) => [p.id, POSITION_BY_TYPE[p.element_type] ?? 'MID']));
  const priors = computePriors(i.features, (id) => posOf.get(id));
  const now = i.now ?? new Date();
  const deadlines = i.gws.map((g) => g.deadline);
  // سياق كل ماتش لكل فريق في كل جولة (مرة واحدة)
  const mp = (i.params ?? PARAMS).market;
  const mw = mp?.weight ?? 0;
  const mwDef = mp?.def ?? mw;
  const ctxByGwTeam = i.gws.map((g) => {
    const m = new Map<number, FixtureContext[]>();
    for (const f of i.fixtures) {
      if (f.event !== g.id) continue;
      for (const team of [f.home, f.away]) (m.get(team) ?? m.set(team, []).get(team)!).push(fixtureContext(i.strength, team, f, i.market?.[f.id], mw, mwDef));
    }
    return m;
  });
  const bp = (i.params ?? PARAMS).bonus;
  const pen = (i.params ?? PARAMS).pens;
  const cal = (i.params ?? PARAMS).calib;
  return i.players.map((p) => {
    const pos = posOf.get(p.id)!;
    const rates = playerRates(i.features.players[p.id], priors[pos], i.params);
    const avail = i.ignoreAvailability ? deadlines.map(() => 1) : availability(p, deadlines, now);
    let next: FixturePrediction[] = [];
    const byGw: FixturePrediction[][] | undefined = i.keepFixtures ? [] : undefined;
    const xp = i.gws.map((_g, k) => {
      const a = avail[k]!;
      const ctxs = ctxByGwTeam[k]!.get(p.team) ?? [];
      if (a <= 0) {
        if (k === 0) next = ctxs.map((c) => predictWithContext(rates, pos, c, pts, 0, bp));
        byGw?.push([]);
        return 0;
      }
      let sum = 0;
      const preds = ctxs.map((c) => predictWithContext(rates, pos, c, pts, a, bp));
      if (pen && i.penOrder?.[p.id] === 1) {
        for (const x of preds) {
          // المسدد الأول: xG البلنتي × بلنتيات الفريق المتوقعة (مرتبطة بهجوم الفريق في الماتش) × احتمال إنه في الملعب
          const c = ctxs.find((y) => y.fixture === x.fixture)!;
          const extra = pen.weight * pen.perMatch * pen.xgPerPen * c.rAtt * (x.mins / 90);
          x.xg += extra;
          x.xp += extra * pts.goal[pos];
        }
      }
      // معايرة المستوى (D35): الموديل بيقلل حوالي 0.3 نقطة في المتوسط
      if (cal) for (const x of preds) x.xp = x.xp * cal.mult + cal.perApp * x.pPlay;
      for (const x of preds) sum += x.xp;
      if (k === 0) next = preds;
      byGw?.push(preds);
      return sum;
    });
    return byGw ? { id: p.id, team: p.team, pos, xp, next, rates, avail, byGw } : { id: p.id, team: p.team, pos, xp, next, rates, avail };
  });
}
