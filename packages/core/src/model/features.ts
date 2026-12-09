/**
 * مواصفات اللاعب: مجاميع بوزن بيقل مع الوقت (exponential decay)، وبتتحدث جولة بجولة.
 * عشان كده السيرفر بيضيف جولة واحدة في التشغيلة من غير ما يرجع للتاريخ كله،
 * والـ backtest بيبني نفس المواصفات لحد أي جولة.
 *  - "سريع" (half-life 3 جولات): الدقايق والبداية، لأن مكان اللاعب في التشكيلة بيتغير بسرعة.
 *  - "بطيء" (half-life 10 جولات): المعدلات (xG وxA والسيفز والـ DC والكروت والبونص).
 */
import type { PlayerGw } from './data';
import { PARAMS } from './params';

/** نسخة شكل المواصفات: لو اتغيرت (أو نص العمر اتغير)، السيرفر بيعيد بنا المواصفات من الجولات المحفوظة */
export const FEATURES_VERSION = 2;
export const FAST_HL = PARAMS.hl.fast;
export const SLOW_HL = PARAMS.hl.slow;

export interface PlayerFeatures {
  id: number;
  // سريع
  fOpp: number;
  fSt: number;
  fApp: number;
  fM60: number;
  fMin: number;
  // بطيء
  sMin: number;
  sSt: number;
  sXg: number;
  sXa: number;
  sSv: number;
  sDch: number;
  sYc: number;
  sRc: number;
  sBn: number;
  /** BPS بوزن بطيء */
  sBps: number;
  /** فرص اللعب (جولات فريقه) بوزن بطيء */
  sOpp: number;
  /** آخر 3 جولات لعب فيها فريقه: نسبة البداية فيها (1 بدأ، 0 مبدأش) من الأقدم للأحدث */
  ls: number[];
  // للـ baseline والعرض
  last: number[];
  seasonPts: number;
  seasonGws: number;
  seasonMin: number;
}

export interface FeatureState {
  gw: number;
  /** نص العمر [سريع، بطيء] اللي المواصفات اتبنت بيه */
  hl?: [number, number];
  v?: number;
  players: Record<number, PlayerFeatures>;
}

export function emptyFeatures(hl: { fast: number; slow: number } = PARAMS.hl): FeatureState {
  return { gw: 0, hl: [hl.fast, hl.slow], v: FEATURES_VERSION, players: {} };
}

function blank(id: number): PlayerFeatures {
  return {
    id, fOpp: 0, fSt: 0, fApp: 0, fM60: 0, fMin: 0,
    sMin: 0, sSt: 0, sXg: 0, sXa: 0, sSv: 0, sDch: 0, sYc: 0, sRc: 0, sBn: 0, sBps: 0, sOpp: 0, ls: [],
    last: [], seasonPts: 0, seasonGws: 0, seasonMin: 0,
  };
}

/**
 * يضيف جولة للمواصفات (لازم الجولات تتضاف بالترتيب).
 * teamFixtures: عدد ماتشات كل فريق في الجولة، عشان اللاعب اللي فريقه لعب ومنزلش يتحسب عليه "فرصة" ضاعت.
 */
export function addGameweek(
  state: FeatureState,
  gw: number,
  rows: PlayerGw[],
  teamFixtures: Map<number, number>,
  playerTeam: Map<number, number>,
): FeatureState {
  if (gw <= state.gw) return state;
  const [hf, hs] = state.hl ?? [PARAMS.hl.fast, PARAMS.hl.slow];
  state.hl = [hf, hs];
  const steps = gw - state.gw;
  const df = Math.pow(0.5, steps / hf);
  const ds = Math.pow(0.5, steps / hs);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ids = new Set<number>([...Object.keys(state.players).map(Number), ...byId.keys(), ...playerTeam.keys()]);
  for (const id of ids) {
    const p = (state.players[id] ??= blank(id));
    p.fOpp *= df; p.fSt *= df; p.fApp *= df; p.fM60 *= df; p.fMin *= df;
    p.sMin *= ds; p.sSt *= ds; p.sXg *= ds; p.sXa *= ds; p.sSv *= ds; p.sDch *= ds; p.sYc *= ds; p.sRc *= ds; p.sBn *= ds;
    p.sBps *= ds; p.sOpp *= ds;
    const r = byId.get(id);
    const team = playerTeam.get(id);
    const fx = r?.fx ?? (team !== undefined ? teamFixtures.get(team) ?? 0 : 0);
    if (fx > 0) {
      p.fOpp += fx;
      p.sOpp += fx;
      p.ls.push(Math.min(1, (r?.st ?? 0) / fx));
      if (p.ls.length > 3) p.ls.shift();
      p.seasonGws += 1;
      p.last.push(r?.pts ?? 0);
      if (p.last.length > 6) p.last.shift();
    }
    if (!r) continue;
    p.fSt += r.st; p.fApp += r.app; p.fM60 += r.m60; p.fMin += r.min;
    p.sMin += r.min; p.sSt += r.st; p.sXg += r.xg; p.sXa += r.xa; p.sSv += r.sv; p.sDch += r.dch;
    p.sYc += r.yc; p.sRc += r.rc; p.sBn += r.bn; p.sBps += r.bps;
    p.seasonPts += r.pts;
    p.seasonMin += r.min;
  }
  state.gw = gw;
  return state;
}

/** نسخة مضغوطة للتخزين (أرقام مقرّبة) */
export function packFeatures(s: FeatureState): string {
  const r = (x: number) => Math.round(x * 1000) / 1000;
  const rows = Object.values(s.players).map((p) => [
    p.id, r(p.fOpp), r(p.fSt), r(p.fApp), r(p.fM60), r(p.fMin),
    r(p.sMin), r(p.sSt), r(p.sXg), r(p.sXa), r(p.sSv), r(p.sDch), r(p.sYc), r(p.sRc), r(p.sBn),
    p.last, p.seasonPts, p.seasonGws, p.seasonMin, r(p.sBps), r(p.sOpp), p.ls,
  ]);
  return JSON.stringify({ gw: s.gw, hl: s.hl, v: s.v, rows });
}

export function unpackFeatures(text: string | null | undefined): FeatureState {
  if (!text) return emptyFeatures();
  const o = JSON.parse(text) as { gw: number; hl?: [number, number]; v?: number; rows: any[][] };
  const players: Record<number, PlayerFeatures> = {};
  for (const a of o.rows) {
    const [id, fOpp, fSt, fApp, fM60, fMin, sMin, sSt, sXg, sXa, sSv, sDch, sYc, sRc, sBn, last, seasonPts, seasonGws, seasonMin, sBps, sOpp, ls] = a;
    players[id] = {
      id, fOpp, fSt, fApp, fM60, fMin, sMin, sSt, sXg, sXa, sSv, sDch, sYc, sRc, sBn, last, seasonPts, seasonGws, seasonMin,
      sBps: sBps ?? 0, sOpp: sOpp ?? 0, ls: ls ?? [],
    };
  }
  // المواصفات القديمة (قبل المرحلة 7) اتبنت بنص عمر 3 و10
  return { gw: o.gw, hl: o.hl ?? [3, 10], v: o.v ?? 1, players };
}

/** هل المواصفات المحفوظة محتاجة تتبني من الأول (شكل قديم أو نص عمر مختلف عن الإعدادات الحالية) */
export function featuresStale(s: FeatureState, hl: { fast: number; slow: number } = PARAMS.hl): boolean {
  return s.v !== FEATURES_VERSION || !s.hl || s.hl[0] !== hl.fast || s.hl[1] !== hl.slow;
}

/**
 * إعادة بنا المواصفات من الأول من صفوف الجولات المحفوظة (لما الشكل أو نص العمر يتغير بعد تدريب جديد).
 * fixtures: ماتشات الجولات اللي فاتت (عشان اللاعب اللي فريقه لعب ومنزلش يتحسب عليه فرصة).
 */
export function rebuildFeatures(
  gwRows: Record<number, PlayerGw[]>,
  fixtures: { event: number | null; home: number; away: number }[],
  playerTeam: Map<number, number>,
): FeatureState {
  const st = emptyFeatures();
  const gws = Object.keys(gwRows).map(Number).sort((a, b) => a - b);
  for (const gw of gws) {
    const tf = new Map<number, number>();
    for (const f of fixtures) {
      if (f.event !== gw) continue;
      tf.set(f.home, (tf.get(f.home) ?? 0) + 1);
      tf.set(f.away, (tf.get(f.away) ?? 0) + 1);
    }
    addGameweek(st, gw, gwRows[gw] ?? [], tf, playerTeam);
  }
  return st;
}
